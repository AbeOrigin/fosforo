# Fósforo — Work plan by phases

Each phase ends with **binary exit criteria**: they are met or they are not, and anyone
can check them by running something. A phase is not closed until all its criteria are green,
`docs/ultraman-findings.md` is updated with what came up in it, and it is merged to `main`.

It complements §8 of `docs/SPEC.md`: same pieces, but ordered in vertical slices to get
something working end to end as early as possible, and with the parts §8 did not assign to anyone
(UI, Better Auth, deployment). Mapping to §8 in the "Spec" column.

No time estimates: there is no data yet. Relative size: S < M < L.

| # | Phase | Spec | Size | Depends on |
|---|---|---|---|---|
| 0 | Platform verification and decisions | F0 | M | — |
| 1 | Walking skeleton | — | S | 0 |
| 2 | SQL core | F1 | M | 1 |
| 3 | Minimal anonymous API + base Ultraman suite | F3, F4 | M | 2 (contracts) |
| 4 | Web client: encryption, pages, i18n | F6 | M | 3 (can start in parallel with 2) |
| 5 | Anti-abuse and storage budget | F2, F4 | L | 3 |
| 6 | First deployment: anonymous MVP in production | F5 | M | 4, 5 |
| 7 | Accounts, panel and API keys | F1, F3, F4 | L | 6 |
| 8 | v1 wrap-up | F6, §10 | S | 7 |
| 9 | Friends: send secrets without a link (post-v1, §4.6) | §4.6 | L | 8 |

Order: 0 → 1 → 2 → 3 → (4 and 5 in parallel) → 6 → 7 → 8 → 9. Phase 4 can start with the
encryption module as soon as Phase 1 closes, because it does not depend on the backend.

---

## Decisions (made on 2026-12-19, already applied to the spec)

| # | Problem | Decision |
|---|---|---|
| D1 | §2 says the ID does not reach the logs, but `GET /api/secrets/:id` put it in the route. | **The ID goes in the body:** `POST /api/secrets/status`, `/reveal` and `/burn` with `{ id }`. |
| D2 | The consumption rate limit (60/min per IP) breaks Ultraman's spike, which comes from a single IP. | **`TEST_MODE` turns off the consumption rate limit.** In production it stays on. |
| D3 | It did not say where the per-IP rate limit counter is stored. | **In SSR memory.** Ceiling: it is per instance. Bounded by the global cap and the budget, which are in the database. |
| D4 | `storage_usage` as a single row serializes all inserts and deletes. | **Accepted**, with a `ponytail:` comment stating the ceiling. |
| D5 | Does the email have to be verified to have an account? | **Yes.** `requireEmailVerification: true`. The pipelines read the email in Mailpit. Email sending in the cloud still to be confirmed (Phase 6). |

---

## Phase 0 — Platform verification and decisions

**Goal:** replace every **[VERIFY]** in the spec with a fact or its plan B, and close D1–D4.

**Tasks**
- `aws amplifygen3 local init --type fullstack` in a throwaway folder. Inspect the
  structure it generates and the types in `node_modules/@aws-amplifygen3/*`.
- Resolve the 10 rows of the Phase 0 table in the spec (anonymous Data API, RLS with Better Auth,
  Bearer token, emails, real IP, Postgres/`pgcrypto`, vCPU per build, subdomain, 7-day pause,
  status code breakdown in Ultraman's load report).
- Find out whether the compute function scales to more than one instance. D3 and the in-memory throttle need it.
- Create `docs/ultraman-findings.md` with its format: what you wanted to test, what was missing, workaround.

**Done when**
- [ ] `docs/phase0-findings.md` has the 10 rows, plus the instances one, each with status
      `verified` or `plan B`, the evidence (command and output, or link to the docs) and which phases change.
- [ ] D1–D4 are decided and §2/§7 of the spec reflect the decision.
- [ ] No **[VERIFY]** in the spec is left unanswered in `phase0-findings.md`.
- [ ] `docs/ultraman-findings.md` exists.

**Breakdown**

| # | Task | Done when |
|---|---|---|
| 0.1 | Install AWS CLI v2 with `amplifygen3`, and Docker or Finch | `aws amplifygen3 --version` responds |
| 0.2 | `local init --type fullstack` in a throwaway folder | The structure and commands are noted in `phase0-findings.md` |
| 0.3 | Read the `@aws-amplifygen3/*` types (Data API, auth, Astro adapter) | Notes on roles, session and adapter |
| 0.4 | Local database: Postgres version, `pgcrypto`, anonymous role limited to `EXECUTE` | Output of `select version()` and a grant test |
| 0.5 | Better Auth: user in RLS, Bearer token, emails | Each point is left as `verified` or `plan B`, with evidence |
| 0.6 | Test deploy to `preview` (**triggered by the owner**, spends vCPU) | Build vCPU, IP header, subdomain and instances measured |
| 0.7 | 7-day pause: whether a daily request counts as activity | Answer from the docs, or plan B: auto-resume in the cron |
| 0.8 | Small Ultraman load against local | Noted whether the report breaks down status codes |
| 0.9 | Decide D1–D4 (**with the owner**) and update the spec | §2 and §7 reflect the decisions |
| 0.10 | Create `docs/ultraman-findings.md` | It exists, with the defined format |

**Plans B that change later phases** (note which one applies):
- Data API not limitable → in Phase 2 the SSR connects directly to Postgres with a minimal role, with no grants to `anon`.
- No Better Auth Bearer token → in Phase 7 the pipelines extract the session cookie.
- No email sending → in Phase 7 login is with GitHub via Better Auth.
- No trusted IP → in Phase 5 the rate limit is global-only.

## Phase 1 — Walking skeleton

**Goal:** the whole chain working with the bare minimum: Astro SSR, the local backend, one
migration, one endpoint, one Ultraman pipeline and the CI.

**Tasks**
- Astro SSR project with the Amplify Gen 3 adapter, and `/s` as an empty static page.
- First SQL migration (empty `secrets` table), applied by `aws amplifygen3 local run`.
- One real endpoint that needs nothing more than the table, for example a secret's status, which returns 410 in JSON error format.
- `/ultraman/smoke`: a pipeline that hits that endpoint and expects the 410.
- GitHub Actions workflow on every PR: local backend in Docker → `ultraman-app/run-action` → JUnit report.
  The repo is public, so it does not consume quota; it still goes without artifacts (`cache` if files need to be passed).

**Breakdown**

| # | Task | Done when |
|---|---|---|
| 1.1 | Astro SSR with the Gen 3 adapter; static home and `/s` | `local run` serves both pages |
| 1.2 | Migration `001` with the `secrets` table | The table exists after `local run` on a clean database |
| 1.3 | Status endpoint | A `curl` to a nonexistent ID returns 410 with `{ "error": {...} }` |
| 1.4 | `/ultraman/smoke` pipeline | Passes locally |
| 1.5 | CI workflow on every PR | The PR shows the green check and the JUnit report |
| 1.6 | README section for running locally | A clean clone comes up following only the README |

**Done when**
- [ ] `aws amplifygen3 local run` comes up from a clean clone following only the README.
- [ ] The smoke pipeline passes locally and in a PR, and the JUnit report shows up in the run.
- [ ] The CI does not do any cloud deploy.

## Phase 2 — SQL core

**Goal:** all critical data logic in SQL functions, with their limits in the database.

**Tasks**
- First task: fix the function signatures (`create_secret`, `secret_status`,
  `reveal_secret`, `burn_secret`, `purge_expired`) in `docs/SPEC.md` or in a migration
  comment. Phase 3 depends on those signatures, not on the implementation.
- `secrets` schema with the `CHECK`s from §5, 128-bit IDs.
- `SECURITY DEFINER` functions with a fixed `SET search_path`, and `EXECUTE` only for whoever needs it.
- `storage_usage` adding and subtracting in the same transaction as every insert, delete, burn and purge (per D4).
- `purge_expired` in batches with `FOR UPDATE SKIP LOCKED`.
- A SQL test script that runs against the local database (asserts in SQL, no framework).

**Done when**
- [ ] The `CHECK`s reject: anonymous with 6 reads, a 25 h TTL or a ciphertext over 16,400 bytes; anyone with 51 reads or an 8-day TTL.
- [ ] 100 concurrent `reveal_secret` on a 1-read secret: exactly one row returned and the row does not exist at the end.
- [ ] An expired secret cannot be revealed even if it is still in the table.
- [ ] `storage_usage` returns to 0 after creating N secrets and consuming, burning or purging them.
- [ ] The anonymous role cannot `SELECT` on `secrets` (or, with plan B, the Data API is closed).
- [ ] The test script runs in the CI.

## Phase 3 — Minimal anonymous API and base Ultraman suite

**Goal:** create, query and reveal without an account, tested by Ultraman. No PoW or rate limit yet.

**Tasks**
- `POST /api/secrets` (anonymous), status and reveal (routes per D1), error format from §7,
  `Cache-Control: no-store`, CORS closed.
- Validation in the SSR: size, reads and TTL within the anonymous mode caps → 422.
- `TEST_MODE`: minimum TTL of 2 s, `reveal_audit` table and the rate limit adjustment decided in D2.
  If it starts with `TEST_MODE` in production, it throws an error.
- Pipelines 1 (single read), 2 (TTL) and 5 (spike), all with a `finally:` that burns what it created.

**Done when**
- [ ] Pipelines 1, 2 and 5 pass locally and in the CI.
- [ ] Local spike: exactly one 200, the rest 410, zero 5xx (via Ultraman's breakdown, or with `count = 1` in `reveal_audit`).
- [ ] Starting with `TEST_MODE=on` and the production environment makes startup fail (checked by a test).
- [ ] Every API response has `Cache-Control: no-store`.

## Phase 4 — Web client: encryption, pages and i18n

**Goal:** a person can create and open a secret from the browser.

**Tasks**
- Encryption module (AES-256-GCM with Web Crypto, fresh key and IV per secret) with unit tests.
- Home with the creation form and the `/s#<id>.<key>` URL to copy once.
- Static `/s`: reads the fragment, `history.replaceState`, queries the status, "Reveal" button,
  decrypts in memory and displays with `textContent`. Clear message for the 410.
- Pages in Spanish and English.
- Headers: strict CSP without inline scripts, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`.

**Done when**
- [ ] The encryption unit tests pass: round trip, different IV on every call, a tampered ciphertext fails.
- [ ] Full flow locally in the browser, in both languages.
- [ ] In the DevTools Network tab, no request contains the plaintext or the key (noted with screenshots in the PR).
- [ ] The address bar and the history do not keep the fragment after opening `/s`.
- [ ] The console shows no CSP violations.

## Phase 5 — Anti-abuse and storage budget

**Goal:** nobody can fill the GiB and pause the backend. It is a requirement to go to production.

**Tasks** (section 6 of the spec)
- `GET /api/pow` and stateless PoW verification on anonymous creation.
- Rate limit by HMAC(IP, daily salt), per D3 and the Phase 0 IP finding.
- Global hourly cap on anonymous secrets and budget cutoff (60 % anonymous, 85 % authenticated) → 503 + `Retry-After`.
- In-memory throttle in the SSR.
- Kill switch: `ANON_CREATE=off`, `READ_ONLY=on`.
- Own measurement of the real database size (`pg_database_size`), compared against `storage_usage`. The
  platform does not warn before pausing, and a storage pause cannot be resumed (Phase 0, §0.7).
- Pipeline 6 (abuse).

**Done when**
- [ ] Pipeline 6 passes: oversized payload → 422, excess creations → 429, exhausted budget → 503 with `Retry-After`.
- [ ] An anonymous creation without PoW or with an expired PoW (over 2 min) is rejected.
- [ ] Filling the anonymous budget locally returns 503, and the backend keeps answering reveals.
- [ ] With `ANON_CREATE=off` anonymous creation is rejected; with `READ_ONLY=on` all creation is rejected.
- [ ] The Phase 1 and 3 pipelines are still green.

## Phase 6 — First deployment: anonymous MVP in production

**Goal:** the anonymous product working in the cloud, within Basic, with the daily purge.

**Tasks**
- AWS account with the Paid plan and a USD 1 budget alert (done by the owner).
- Deploy to `preview`, then to `production`. Deploys only when merging to `main`.
- `POST /api/internal/purge` with a token that is only good for that. Daily cron in GitHub Actions,
  plus the `backend resume` with a limited OIDC role if Phase 0 said it is needed.
- Manual workflow: 20 concurrent reveals against `preview`.
- Terms pages and the "Report" button (sends only the ID).
- Short CloudWatch Logs retention.
- Phase 0 pending items that only show up in the cloud (`phase0-findings.md`, "Phase 0 status"):
  real IP header, vCPU per build, subdomain, function instances, email sending without own SMTP,
  and whether a daily request moves "Last used".

**Done when**
- [ ] The production URL serves the full create and reveal flow.
- [ ] Sharing a link over WhatsApp, Slack and Telegram does not consume the secret (the status is still 1 read after the preview).
- [ ] The manual test of 20 reveals against `preview` gives one 200 and 19 410s.
- [ ] The cron ran at least once and deleted the expired ones (`{ deleted }` > 0 with a seeded expired secret).
- [ ] The month's usage in the Amplify console is below 10 % of each Basic quota and the AWS cost is $0.

## Phase 7 — Accounts, panel and API keys

**Goal:** the full authenticated mode from §4.1 and §4.4.

**Tasks**
- Better Auth: sign-up and login (email or GitHub, per Phase 0).
- Authenticated creation with the authenticated limits (50 reads, 7 days, 32 KB).
- `GET /api/me/secrets`, `POST /api/secrets/burn` (burn), RLS so each user sees only their own metadata.
- API keys: create (shown once), list by prefix, revoke; `validate_api_key` in SQL with SHA-256.
- Panel in the UI, in both languages.
- Pipelines 3 (RLS) and 4 (API keys), with users with a random email per run.

**Done when**
- [ ] Pipelines 3 and 4 pass locally and in the CI.
- [ ] B can neither see nor burn A's (403/404), and A gets neither `ciphertext` nor `iv` through any Data API path.
- [ ] A revoked API key gives 401, and `last_used_at` is updated on every use.
- [ ] The database stores only the key's hash, never the full key.
- [ ] Deployed to production with a manual deploy.

## Phase 8 — v1 wrap-up

**Goal:** meet all the acceptance criteria from §10.

**Tasks**
- README section on how to audit in DevTools that nothing sensitive leaves the browser.
- Review `docs/ultraman-findings.md`: each finding with its workaround and, where applicable, the ticket opened in Ultraman.
- Go through the traceability table below, criterion by criterion.

**Done when**
- [ ] All the §10 criteria are checked in the table below, with the evidence linked.

---

## Traceability to the acceptance criteria (§10)

| §10 criterion | Closed by |
|---|---|
| Comes up with `aws amplifygen3 local run` and deploys without errors on Basic | 1 (local), 6 (deployment) |
| In DevTools, neither the plaintext nor the key appear in any request | 4 |
| Unit tests for the encryption module | 4 |
| Sharing the link in messaging apps does not consume the secret | 6 |
| All Ultraman pipelines green, locally and in GitHub Actions | 3, 5, 7 |
| Local spike: exactly one 200, the rest 410, zero 5xx | 3 |
| Filling the anonymous budget returns 503 without pausing the backend | 5 |
| `docs/ultraman-findings.md` with the findings | 0 (created), each phase (updated), 8 (reviewed) |
