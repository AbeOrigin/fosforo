# Fósforo — Product and architecture specification (v2)

Zero-knowledge ephemeral secrets vault. v2 merges the original spec with the plan that
closes the risks found when evaluating it against Amplify Gen 3 Basic.

Legend: **[VERIFY]** = assumption about Amplify Gen 3 not yet confirmed; resolved in Phase 0.

---

## 1. Goal

Open source web application (public GitHub repo) for sharing sensitive text (passwords,
`.env`, tokens) through self-destructing links, with two simultaneous goals:

- **Real product** on Amplify Gen 3 Basic plan ($0/month), ready to move to Pro ($20/month)
  without a redesign.
- **Real test bench for Ultraman**: clean APIs, verifiable security rules and
  atomic concurrency, validated end-to-end with versioned pipelines, load tests and CI.
  Findings about Ultraman are recorded in `docs/ultraman-findings.md`.

## 2. Core security principle (zero-knowledge)

- Encryption and decryption 100 % in the browser: AES-256-GCM with the Web Crypto API.
- Random 256-bit key per secret; a fresh 96-bit IV per secret.
- The backend receives only `ciphertext`, `iv` and configuration (reads, expiration).
- **Link format: `https://<host>/s#<id>.<key>`**. Everything goes in the fragment, which the browser
  never sends to the server. Not even the ID appears in CDN logs. The `/s` page is 100 % static.
- After reading the fragment, `history.replaceState` removes it from the address bar and the history.
- No third-party scripts or analytics. `Referrer-Policy: no-referrer`.
- The README documents how to audit in DevTools that neither the plaintext nor the key leave the browser.

## 3. Stack and platform constraints

- **Infrastructure:** Amplify Gen 3 — serverless PostgreSQL (17.12, verified locally), versioned SQL
  migrations, RLS, PostgREST-style Data API, Better Auth.
- **Web:** Astro SSR with the official Amplify Gen 3 adapter. Static pages whenever possible
  (home, `/s`, terms); SSR only for the API.
- **Languages:** Spanish / English from v1.
- **Region:** us-east-1.

Basic constraints to respect (see table in `CLAUDE.md`):

- 5 vCPU-hour compute that **includes builds** → no cloud deploys per PR.
- Backend that sleeps after 5 min → no polling or continuous health checks.
- 1 GiB per database branch, and reaching it **pauses the backend** → strict storage budget.
- No own firewall on Basic → anti-abuse implemented in the app.

## 4. Features

### 4.1 Creation

| Mode | Reads | Max TTL | Max payload | Requirements |
|---|---|---|---|---|
| Anonymous | 1 to 5 | 24 h | 16 KB | Proof-of-work + rate limit |
| Authenticated | 1 to 50 | 7 days | 32 KB | Better Auth session with a **verified email** (D5) |
| API key | Same as authenticated | | | Header `Authorization: Bearer <api key>` |

On creation, the user receives the full URL to copy once.

### 4.2 Two-step consumption (protection against previews)

- Opening the link loads a static page from the CDN: **zero compute and zero database**. Preview bots
  (WhatsApp, Slack, Telegram, iMessage) execute nothing else.
- The browser JS queries the status (`POST /api/secrets/status` with `{ id }` in the body):
  available, remaining reads and remaining time, without ciphertext.
- Explicit "Reveal" button → `POST /api/secrets/reveal` with `{ id }` → `ciphertext` + `iv` → decrypted in memory.
- The ID never goes in an API URL, so it does not end up in CDN or compute logs (D1).
- Expired, burned or out of reads → `410 Gone` and a clear message.

### 4.3 Concurrency and atomic self-destruction

A single SQL function, one transaction:

```sql
UPDATE secrets SET reads_left = reads_left - 1
WHERE id = $1 AND reads_left > 0 AND expires_at > now()
RETURNING ciphertext, iv, reads_left;
-- if reads_left = 0: DELETE the row in the same transaction
```

The `UPDATE` takes the row lock; concurrent calls wait and re-evaluate the `WHERE` when it is released,
find the row deleted or at 0 and return 0 rows → 410.

**Invariant:** 100 simultaneous reveals on a 1-read secret → exactly one 200, 99 410s,
zero 5xx and the row does not exist at the end. An expired secret returns 410 even if it is still stored.

### 4.4 Authenticated user panel

- List of active secrets: metadata only (ID, remaining reads, expiration, creation).
  Never ciphertext or iv.
- "Burn now" on own secrets.
- API keys: create with a label (shown in full only once), list by prefix, revoke.

### 4.5 Purging expired secrets

Daily cron in GitHub Actions that calls a dedicated purge RPC (see Phase 5). Purging does not happen in
the create/reveal endpoints, so as not to pollute the p95 measurements of the load tests.

### 4.6 Sending to friends (after v1, not designed)

Owner's request (2026-12-19): with an account, send a secret (text only) to someone on your friends
list, without passing a link. Open points before building it:

- **Zero-knowledge without a link:** the key can no longer travel in the fragment. Public-key
  encryption is needed: each account has a key pair generated in the browser, the secret is encrypted with AES and the
  AES key with the friend's public key. Where the private key lives (wrapped with the password, or
  per device) determines what happens if someone loses their password.
- **Friendship:** request and acceptance, so nobody receives secrets from strangers (no moderation).
- **Inbox:** list of received secrets with the same reads and expiration rules.
- **No WebSockets in Gen 3:** the inbox is queried when opened; there is no live notification.

The interface already anticipates it: the header has room for account access and creating is a sequence of
steps to which a "To whom?" step (link or friend) is added.

## 5. Security and access control

- **IDs:** 128 random bits in base64url, generated on the server.
- **Limits in the database**, not only in the SSR:

```sql
CHECK (owner_id IS NOT NULL OR (
  reads_left <= 5
  AND expires_at <= created_at + interval '24 hours'
  AND octet_length(ciphertext) <= 16384 + 16))
-- plus a general CHECK: reads_left BETWEEN 0 AND 50, TTL <= 7 days, ciphertext <= 32768 + 16
-- (0 and not 1: the last read leaves the row at 0 before the DELETE; the minimum of 1 at creation is validated by
--  create_secret. Verified in Phase 0, see phase0-findings.md §0.8)
```

- **RLS and permissions:**
  - Anonymous role: no access to tables; only `EXECUTE` on the public functions (verified locally, §0.4).
  - Authenticated: `GRANT SELECT` only on metadata columns, policy `owner_id = current user`;
    `DELETE` only of own rows. Never `ciphertext`/`iv` via the Data API.
  - `SECURITY DEFINER` functions with a fixed `SET search_path` and `EXECUTE` only for whoever needs it.
- **API keys:** format `fosforo_<8-char prefix>_<32 random bytes>`, SHA-256 is stored (high entropy,
  no need for bcrypt), lookup by prefix, `revoked_at`, `last_used_at`.
- **Content:** displayed with `textContent`, never as HTML. Strict CSP (`default-src 'self'`,
  no inline scripts, `frame-ancestors 'none'`). Terms page and a "Report" button that sends only the ID.

## 6. Anti-abuse and storage

The main risk: filling 1 GiB pauses the backend on Basic, and ~65,000 anonymous 16 KB secrets are enough.

1. **400 MB payload budget** (the rest of the GiB is left for indexes and dead rows: `DELETE`
   does not shrink the file). A **single-row** `storage_usage` table that adds and subtracts bytes in the same
   transaction as every insert and delete. That serializes all inserts and deletes; it is enough at this scale (D4),
   and if it is ever needed, it is split into N rows. Anonymous creation is cut at 60 % of the budget; authenticated at 85 %. → `503` + `Retry-After`.
2. **Global hourly cap on anonymous secrets** with the invariant
   `hourly_cap × 16 KB × 24 h ≤ anonymous budget`. With 500/hour, at most ~190 MB of live anonymous secrets.
3. **Per-IP rate limit without storing IPs:** key = HMAC(IP, rotating daily salt). Anonymous: 10
   creations/hour. Consumption: 60/minute (stops enumeration). Trusted IP header behind the CDN: [VERIFY] on the first deploy (Phase 6); plan B: global-only rate limit.
   **The counter lives in SSR memory**, with no writes to the database (D3). The ceiling: with N instances, the
   real limit is N times higher. It is bounded by the global cap (point 2) and the budget (point 1), which
   are in the database.
4. **Stateless proof-of-work** for anonymous creation: the server signs with HMAC
   (nonce, timestamp, difficulty, IP hash), does not write to the database, expires after 2 min,
   the browser takes 1-2 s to solve it.
5. **In-memory throttle in the SSR** that drops requests before touching the database.
6. **Kill switch** via environment variable: `ANON_CREATE=off`, `READ_ONLY=on`.
7. **Documented residual risk:** without Pro's WAF, a distributed attack is not fully stopped.
   Trigger to move to Pro.

## 7. API

| Endpoint | Responses |
|---|---|
| `GET /api/pow` | 200 signed challenge |
| `POST /api/secrets` | 201 / 401 / 422 / 429 / 503 |
| `POST /api/secrets/status` `{ id }` | 200 metadata / 410 |
| `POST /api/secrets/reveal` `{ id }` | 200 / 410 / 429 |
| `POST /api/secrets/burn` `{ id }` | 204 / 403 / 404 |
| `GET /api/me/secrets` | 200 metadata list |
| `POST /api/keys` · `GET /api/keys` · `DELETE /api/keys/:id` | 201 / 200 / 204 |
| `POST /api/internal/purge` | 200 `{ deleted }` (purge token) |

- Errors: `{ "error": { "code": "...", "message": "..." } }`.
- `Cache-Control: no-store` on the whole API. CORS closed.
- A secret's ID never goes in the URL (D1); burning also goes through the body, for consistency.
- **`TEST_MODE`** (local and preview only): minimum TTL 2 s, PoW difficulty 0, `reveal_audit` table,
  **no per-IP consumption rate limit** (D2: the spike comes from a single IP, and Ultraman groups 429 and 410 as 4xx).
  If the app starts with `TEST_MODE` in production, it throws an error and does not come up.

## 8. Implementation phases

> The current work order and exit criteria are in `docs/PLAN.md`.

### Phase 0 — Verification (1-2 days). Results in `docs/phase0-findings.md`

| Verify | Plan B |
|---|---|
| Data API anonymous role limitable to `EXECUTE` on functions | Close the Data API; the SSR connects directly to Postgres with a minimal role |
| How RLS sees the Better Auth user | Pass a validated `user_id` from the SSR to `SECURITY DEFINER` functions |
| Better Auth Bearer token for pipelines | Log in within the pipeline + extract the session cookie from the header |
| Sending emails in Gen 3 (account verification) | GitHub login via Better Auth |
| Header with the real IP behind the CDN | No trusted IP: global-only rate limit |
| Postgres version and `pgcrypto` | IDs with `crypto.randomBytes` in Node |
| vCPU consumption of a build | Deploys only when merging to `main` |
| Whether the `*.amplify.app` subdomain can be chosen by name | Use the one assigned |
| Whether a daily request counts as activity for the 7-day pause | Auto-resume in the cron (Phase 5) |
| Whether Ultraman's load report breaks down status codes | `reveal_audit` + ticket for Ultraman |

### Phase 1 — Data and SQL
Schema, `CHECK`s, functions (`create_secret`, `secret_status`, `reveal_secret`, `burn_secret`,
`validate_api_key`, `purge_expired`), RLS and grants.

### Phase 2 — Anti-abuse and storage
Section 6 in full.

### Phase 3 — API and test mode
Section 7 in full.

### Phase 4 — Ultraman suite and CI

Pipelines in `/ultraman`, all with a `finally:` that burns secrets and revokes keys; users with a
random email per run:

1. Single read: create → status → reveal 200 → reveal 410.
2. TTL: create with 2 s → `wait` 3000 ms → reveal 410.
3. RLS: A creates and sees their metadata; A cannot read ciphertext via the Data API; B can neither see nor burn A's; A burns.
4. API keys: generate → create a secret with the key → revoke → 401.
5. Spike: 1-read secret, high arrival rate. 200 and 410 valid, threshold of zero 5xx.
   Exactly one 200: Ultraman's breakdown if it exists; otherwise, a query to `reveal_audit` (`count = 1`).
6. Abuse: payload cap (422), rate limit (429), exhausted budget (503).

Notes: Ultraman does not allow scripts, so the pipelines send a fixed, opaque ciphertext; real
encryption is covered by the unit tests.

**CI (GitHub Actions, every PR):** `aws amplifygen3 local run` in Docker → `ultraman-app/run-action`
→ JUnit report. Fresh database per run. Zero cloud deploys per PR.

**Cloud test:** manual workflow with 20 concurrent reveals against preview, once per release.

### Phase 5 — Operating on Basic

Daily cron (GitHub Actions):
1. Calls `/api/internal/purge` with a token that can only execute the purge.
2. Purges in batches: `DELETE ... WHERE id IN (SELECT id FROM secrets WHERE expires_at < now()
   LIMIT 1000 FOR UPDATE SKIP LOCKED)` until empty or out of time.
3. If the backend reports paused, `aws amplifygen3 backend resume` with an OIDC role limited to that.

Move to Pro if CDN or BCU exceed 70 % of the quota, or if the WAF is needed.

### Phase 6 — Client and audit
Encryption module with unit tests, `replaceState`, audit section in the README.

**Order:** 0 → (1 and 3 in parallel) → 2 → 4 → 5 → 6. Estimate: 3-4 weeks part-time (unmeasured).

## 9. Out of scope for v1

**Only text is shared.** No files, images or binaries of any kind, neither in v1 nor afterwards
(owner's decision, 2026-12-19).

Payments, business emails, multi-team workspaces, advanced auditing,
secondary password on top of the link.

## 10. Acceptance criteria

- Comes up end to end with `aws amplifygen3 local run` and deploys without errors on Basic.
- In DevTools, neither the plaintext nor the key appear in any request.
- Unit tests for the encryption module.
- Sharing the link in messaging apps does not consume the secret.
- All Ultraman pipelines green locally and in GitHub Actions.
- Local spike on a 1-read secret: exactly one 200, the rest 410, zero 5xx.
- Filling the anonymous budget returns 503 without pausing the backend.
- `docs/ultraman-findings.md` with the findings about Ultraman.

## 11. Account and costs

- AWS account with the **Paid plan** (the Free plan closes on its own after 6 months), USD 1 budget
  alert. Amplify assigns Basic by default.
- Expected cost: $0. The only optional paid item is the domain (`fosforo.dev`), bought from an
  external registrar with its own DNS (Route 53 is billed separately).
- Public repo → GitHub Actions at no cost.
