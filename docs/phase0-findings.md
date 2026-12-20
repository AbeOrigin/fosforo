# Phase 0 — Findings

Status: `verified` (with evidence) · `plan B` · `pending`.

## 0.1 Tools — verified (2026-12-19)

| Tool | Version |
|---|---|
| AWS CLI | `aws-cli/2.44.5 Python/3.14.10 Windows/11 exe/AMD64` (winget `Amazon.AWSCLI`, user install in `%LOCALAPPDATA%\Programs\Amazon\AWSCLIV2`) |
| Docker | 29.10.2 (daemon running) |
| Node | v24.22.2 |

Output of `aws amplifygen3 help`. The subcommands are: `access-control`, `app`, `backend`, `branch`, `cache`,
`create`, `db`, `deploy`, `deployment`, `domain`, `env`, `integration`, `local`, `logs`, `logs-config`,
`migration`, `network`, `rollback`, `telemetry`, `templates`, `var`.

What the help says and has not been tested yet:
- `local`: "offline, no credentials" (init, run, migrations). Local Phase 0 needs no AWS account.
- `create` creates the app in the cloud and writes `amplify.jsonc`. It needs credentials.
- `templates`: auth email templates. It hints that emails are sent (answered by 0.5).
- `integration`: S3, DSQL, Bedrock, custom. **Do not use** (Basic restriction).
- `telemetry`: anonymous usage collection. **Enabled by default** (verified in 0.2). Disable it with
  `aws amplifygen3 telemetry disable` or with `AWS_AMPLIFY_TELEMETRY=0`.

## 0.2 `local init` and `local run` — verified (2026-12-19)

`aws amplifygen3 local init --type fullstack --app fosforo-p0`, run in an empty folder:
- It makes no cloud calls and asks for no credentials. It warns that without `package.json` or `index.html` the `deploy` will fail.
- It generates:
  - `amplify.jsonc`: `name`, empty `production` and `preview` environments, and `backend.auth.emailAndPassword.enabled: true`.
    Auth is enabled by default and is Better Auth (unverified name: the config just says `auth`).
  - `amplify.local.json`: local project name with a random suffix (`fosforo-p0-e609f6`). It is in `.gitignore`.
  - `.secrets/db_password`, also in `.gitignore`.
  - `migrations/`, empty. Migrations go there as `migrations/*.sql`.
- It installed no packages because there was no `package.json`. The init has to be repeated once the Astro app exists.

`aws amplifygen3 local run` uses the image `public.ecr.aws/k2e6k2x7/local` version 1.2.1, signature-verified
(`revocation_checked: false` without credentials). It starts two containers, all bound only to `127.0.0.1`:

| Service | Local port |
|---|---|
| Backend gateway (Data API `/rest/<table>`) | 3001 (→ 8443 in the container) |
| Postgres (`postgresql://amplify_admin@localhost:5432/amplify`) | 5432 |
| Local console | 54323 |
| Mailpit (catches emails), UI and SMTP | 8025 and 1025 |

- The command exits after starting the stack: the containers keep running until `local stop`.
- **Anonymous Data API access:** header `apikey: hpk_v1.local` (the "publishable key"), with RLS applied.
- **`service_role`:** request signed with SigV4, which bypasses RLS. Locally any credential signs.
- Mailpit exists, so the backend sends auth emails. Locally they can be read through its API, which
  lets pipelines verify accounts (confirmed in 0.5).
## 0.4 Local database and anonymous role permissions — verified (2026-12-19)

**Postgres 17.12** (`x86_64-amazon-linux-gnu`). Extensions available without installing: `pgcrypto` 1.3,
`uuid-ossp`, `pg_stat_statements`.

- **`pgcrypto`:** `amplify_admin` can install it with `create extension pgcrypto schema extensions`
  (tested inside a transaction with rollback). A 128-bit base64url ID comes out like this:
  `rtrim(translate(encode(extensions.gen_random_bytes(16),'base64'),'+/','-_'),'=')`, and gives 22 characters.
  → **Plan A for IDs: in SQL.** Unverified: that the role that runs migrations
  (`amplify_migration`, `NOINHERIT`) can also install it. This shows up in the first real migration.

**Roles** (PostgREST style). `authenticator` logs into the database and switches to `anon`, `authenticated` or
`service_role`. `service_role` and `amplify_admin` have `BYPASSRLS`.

**Auth helpers** in the `auth` schema: `auth.uid()` (text), `auth.role()`, `auth.email()` and `auth.jwt()`.
The migration template uses `owner_id text default auth.uid()` and policies
`(select auth.uid()) = owner_id`. → RLS sees the session user directly. Still to be tested with a
real user in 0.5.

**What the platform does on its own:**
- Event triggers on `ddl_command_end`. `amplify_auto_enable_rls` enables RLS on every new table.
  `amplify_views_security_invoker` sets views to `security_invoker`. There is also one that rejects
  reserved schema names.
- Default privileges in `public`: new tables, sequences and functions grant permissions only to
  `service_role` and `amplify_admin`. **Neither `anon` nor `authenticated` gets anything**, not even `EXECUTE`
  on functions, because `PUBLIC` is removed from the default privileges.
- `local migration apply` warns (`no_api_grant`) when a table has no grants for the API. It is
  informational and does not fail.

**Data API test** with the disposable migration `probe_anon_execute`: a table without grants, a
`SECURITY DEFINER` function with `grant execute ... to anon`, and another function without a grant.

| Request | Result |
|---|---|
| anon `GET /rest/probe_secrets` | **401** `42501 permission denied for table` |
| anon `POST /rest/rpc/probe_status` | **200** `1`: the function reads the table with its owner's permissions |
| anon `GET /rest/rpc/probe_status?p_id=a` | 200. PostgREST allows GET on `stable` functions; volatile ones only go through POST |
| anon `POST /rest/rpc/probe_hidden` (no grant) | **401** `permission denied for function` |
| anon `probe_whoami` | `current_user = anon`, `auth.uid() = null`, `auth.role() = anon` |
| no `apikey` | 401 `invalid_credential` |
| `service_role` (SigV4) `GET /rest/probe_secrets` | 200 with the rows: it bypasses grants and RLS |
| anon `GET /rest/` | 200: the OpenAPI schema is public and lists the exposed functions |

→ **Plan A confirmed: the anonymous role can be limited to `EXECUTE` on specific functions.** There is no need
to close the Data API.

Design consequences:
- Every new function needs its explicit `grant execute ... to anon/authenticated`. Without the grant, the
  API returns 401, so a test per function is advisable.
- `reveal_secret` and `burn_secret` have to be `volatile` (the default) so they can't be called through GET.
- The names of the public functions are visible at `/rest/`. That is not a problem, because the repo
  is public.
- The Data API returns **401** where the spec expected 403 or 404. If the SSR passes Data API responses
  through as they are, the codes have to be translated. This is decided in Phase 3.

## 0.3 SDK and Astro adapter — verified (2026-12-19)

With a `package.json` present, `local init --type fullstack` installs four packages (all at 1.0.0):
`@aws-amplifygen3/backend-client-js`, `auth-js`, `postgrest-js` and `db-js`. It also adds to `amplify.jsonc`
a `deploy` block with `npm ci`, `npm run build` and `output_directory: dist`. **It does not install the Astro
adapter**: it exists on npm as `@aws-amplifygen3/adapter-astro` 1.0.1 (peer `astro >=5`; the test app
has Astro 7.5.2). The READMEs say nothing: the documentation is in the `.d.ts` files.

| Package | Purpose |
|---|---|
| `backend-client-js` | `createClient(url, publishableKey)` or `createClientFromEnv()`, which reads `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY`. Exposes `.from()` and `.rpc()` (supabase-js style, on top of `@supabase/postgrest-js`) and `.auth`. The same client is `anon` before login and `authenticated` after |
| `auth-js` | Client-side Better Auth (`signUp.email`, `signIn.email`, `getSession`). Server-side: `createServerAuth` reads the session from the request cookies (for SSR) and `createServerAdmin` manages users as `service_role` (list, delete, ban, revoke sessions) |
| `postgrest-js` | The query builder |
| `db-js` | Short-lived Postgres credentials for a direct driver (`pg` or `postgres.js`). It is the plan B path if we ever need to leave the Data API |

- `service_role` from the server: `createClient(url, { awsCredentialsProvider })`, with SigV4 and no key.
  Locally it signs with fake credentials.
- Session modes: `cookie` (backend on the same host) or `token` (on another host, via header). In Node,
  `authMode: 'token'` with `sessionStore: 'memory'` is the way to go.
- `auth.locale` makes auth emails and errors come out in `es` or `en`. Useful for bilingual support.

## 0.5 Better Auth — verified locally (2026-12-19)

Tested in two ways: with the SDK from Node, logging every HTTP request, and by hand with `curl`,
as Ultraman will do it.

**HTTP flow for the pipelines** (every request carries `apikey: <publishable key>`):
1. `POST /auth/sign-up/email` `{email, password, name}` → 200 with `{token, user}` and
   `set-cookie: amplifygen3.session_token=...` (7 days, HttpOnly). You're signed in right away: `autoSignIn` is true.
2. `POST /auth/sign-in/email` `{email, password}` → same as step 1.
3. `GET /auth/token` with the session in `Cookie: amplifygen3.session_token=...` or in the header
   `x-amplifygen3-session: amplifygen3.session_token=...` → `{ "token": "<JWT>" }`. It doesn't need `Origin`.
4. `Authorization: Bearer <JWT>` together with the `apikey` on `/rest/*` → `authenticated` role.

**The JWT:** ES256, lasts **15 min** (900 s). Claims: `sub`, `email`, `email_verified`, `name`, `role`
(`authenticated`), `sid`, `iss`, `aud` (the backend URL), `iat` and `exp`.
→ **Plan A: a Bearer token exists.** Ultraman can extract `token` from the JSON of step 3 and doesn't need the cookie.
We still have to see whether Ultraman can extract a value from `set-cookie` or from the body of step 1; if not, it goes in findings.

**RLS:** with the Bearer, `auth.uid()` returns the Better Auth user `id` and `current_user` is
`authenticated`. → **Plan A: RLS sees the user directly** with `owner_id text default auth.uid()`.

**Errors:**
- Bearer without `apikey` → 401 `invalid_credential`.
- Invalid Bearer → 401 `bearer token not accepted`.
- Empty `Authorization: Bearer ` → treated as `anon`.

**Local environment differences** (the cloud was not tested):
- After `POST /auth/sign-out`, **the JWT still works locally** until it expires. According to the SDK
  types, the deployed backend rejects it once the session no longer exists.
- The rate limit on the auth endpoints is **off locally** and **on in the cloud** (per the schema).
  Pipelines that create users in preview will feel it.

**Emails** (config in the CLI's `auth-config.schema.json`):
- By default **no email is sent**: `emailVerified: false`, and you can sign in anyway.
  Mailpit stayed at 0 messages.
- `emailAndPassword.requireEmailVerification: true` forces verification before signing in and sends the
  email at sign-up. `emailVerification.sendOnSignUp` and `sendOnSignIn` control it separately.
- `platform.customEmail.smtp` is for using your own provider, and is optional. That suggests the cloud
  has a platform sender of its own. **Unverified**, and with no data on its quota.
- Also available are magic link, email OTP, passkeys, 2FA, OAuth (GitHub and generic) and hosted
  login pages (`platform.hostedUi`, off by default).

## 0.8 Spike with Ultraman against local — verified (2026-12-19)

Test with a disposable migration: `probe_create` (1 read) and `probe_reveal`, which does the
`UPDATE … RETURNING` of §4.3, the `DELETE` when it reaches 0, and `raise sqlstate 'PT410'` when there is
no row. Ultraman load test: `before` creates the secret, and the `rate: 100` scenario for 1 s reveals.

| Run | Iterations | 2xx | 4xx | 5xx |
|---|---|---|---|---|
| Ultraman 1.1.1, `rate: 100, for: 1s` | 53 | 1 | 52 | 0 |
| Ultraman 1.1.1, jump to 100/s and 1 s sustained | 97 | 1 | 96 | 0 |
| Ultraman 1.11.0, same as above | 96 | 1 | 95 | 0 |
| Ultraman 1.12.0, same as above | 98 | 1 | 97 | 0 |

→ **The invariant holds locally**, and the row doesn't exist at the end.
→ **The Ultraman report breaks codes down by class and by step**, but doesn't let you require them with a
threshold. A workaround is needed: read the `--json` in CI or use `reveal_audit`. Details in
`docs/ultraman-findings.md` (U1 to U5).

**Verifying from the server** (the owner's idea): each successful reveal is recorded in an audit table,
and a load test `after` block asks the server how many there were.
- The query works: `reveals = 1` and the row doesn't exist.
- But Ultraman **does not fail the run** when an `after` assert fails (U7): exit 0, JUnit with no failures.
- → For CI, the server-side count (`reveal_audit` in `TEST_MODE`) plus a one-line script that reads the
  `--json` is the check that can actually fail. The `after` stays as visible evidence in the report.

Other findings from this test:
- **Spec error:** the `CHECK reads_left BETWEEN 1 AND 50` in §5 makes the last read fail,
  because the `UPDATE` leaves the row at 0 before the `DELETE` (error `23514`, HTTP 400). It has to be
  `BETWEEN 0 AND 50`, with the minimum of 1 validated in `create_secret`. Fixed in the spec.
- **The Data API can return 410:** `raise sqlstate 'PT410'` comes out as `HTTP 410` with
  `{"code":"PT410"}`. So reveal could go straight to the Data API without going through the SSR. Left for D1
  and Phase 3.
- **A `volatile` function called through GET returns 503 `DB_UNAVAILABLE`**, with a misleading message
  ("Aurora failover"). It still isn't executed, which is what matters, but the code is confusing.
- **The Data API doesn't send `Cache-Control: no-store`.** If it's used directly, the `no-store` of §7 isn't met on its own.

## 0.7 Inactivity and storage pause — plan B (2026-12-19)

Sources: the help for `aws amplifygen3 backend resume` and the official documentation
([backend-capacity](https://docs.aws.amazon.com/amplify/latest/userguide/backend-capacity.md),
[pricing](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.md)).

**Inactivity:**
- On Basic, the backend is paused "after 7 days of inactivity". It is documented.
- **What counts as activity: not documented.** It is unknown whether requests to `/rest` and
  `/auth`, database connections, deploys or CLI calls count. `aws amplifygen3 app get` shows
  a "Last used" field, but it isn't defined.
- A paused backend doesn't serve requests, and a request doesn't resume it. It is only resumed with
  `aws amplifygen3 backend resume` (runs in the background; `app get` shows `READY` when done).
  There is no command to pause.
- The 5-minute nap is a different thing: the next request wakes it up in seconds.

→ **Plan B, as the spec foresees:** the daily cron (Phase 6) does the purge and also queries
`aws amplifygen3 app get`. If the backend is paused, it runs `backend resume`, with an OIDC role limited to
`app get` and `backend resume`. Pending for the first deploy: make one request per day and see whether it moves
"Last used". If it does, the resume will almost never be needed.

**Storage: more serious than CLAUDE.md said:**
- The pause triggers when a branch reaches **1 GiB** on Basic (10 GiB on Pro). The GB-month quota (1 per branch,
  2 per account) doesn't pause: what pauses is the size.
- **A backend paused for storage can't be resumed** (the CLI says so). The only ways out are
  **deleting the branch**, that is, losing all the data, or **moving to a plan with a higher limit** and then running
  `backend resume`. The monthly reset doesn't free it.
- It is not documented whether data can be deleted while the backend is paused. Assume it can't.
- There is also no warning before the pause (no email or events), nor a documented metric for the database size per branch.

→ **Design consequence:** reaching 1 GiB in production forces deleting the branch or moving to Pro.
The 400 MB budget of §6 (which cuts off sign-ups at 60 and 85 %) is **not optional**. In addition,
the app has to measure its own size: `pg_database_size` or `pg_total_relation_size` from
`storage_usage` or the cron, because the platform doesn't warn. I'm adding it to Phase 5.

**Other pauses on Basic:**
- **BCU-hours** (100 per backend per month): pauses the backend until the 1st (UTC). After that you have to run
  `backend resume`, because it doesn't come back on its own.
- **Compute vCPU-hours and memory:** doesn't pause the backend. It stops the SSR and builds until the reset.
- **1 M CDN requests or 100 GB transfer:** stops serving the site, not the backend, until the
  next cycle.

**Decided (D5):** email verification is required. The pipelines read the email from Mailpit
(`GET :8025/api/v1/messages`) and follow the link. Whether Ultraman can chain that is tested in Phase 7.

## 0.9 Decisions — closed (2026-12-19)

D1 to D5 are in `docs/PLAN.md` and applied to the spec (§4.1, §4.2, §6, §7).

## Phase 0 status

| Spec item | Status | Where |
|---|---|---|
| Anonymous role limited to `EXECUTE` | verified (plan A) | §0.4 |
| RLS sees the Better Auth user | verified (plan A) | §0.5 |
| Bearer token for the pipelines | verified (plan A) | §0.5 |
| Email sending (account verification) | local verified (Mailpit); cloud **pending** | §0.5, Phase 6 |
| Header with the real IP behind the CDN | **pending**, needs deploy; plan B: global limit only | Phase 6 |
| Postgres and `pgcrypto` | verified: 17.12, IDs in SQL | §0.4 |
| vCPU of a build | **pending**, needs deploy; already decided to deploy only on merge | Phase 6 |
| `*.amplify.app` subdomain by name | **pending**, needs deploy | Phase 6 |
| One request per day avoids the 7-day pause | not documented → plan B: resume in the cron | §0.7 |
| Ultraman's load report breaks down codes | by class yes, enforcing them no → `reveal_audit` + script | §0.8, `ultraman-findings.md` |
| Compute function instances | **pending**, needs deploy; D3 already assumes the worst case | Phase 6 |

Everything that could be resolved locally is closed. The pending items need a cloud deploy and
move to Phase 6, each with its plan B decided, so they don't block Phases 1 to 5.

## Findings during Phase 1 (2026-12-19)

- **`local init` with the adapter installed** writes `output_directory: ".amplify"` in `amplify.jsonc` (without the
  adapter it wrote `dist`). `local run` starts the dev server with `npm run dev -- --port 4321` and passes it
  `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY`. The first `local run` applied the migrations and
  warned `no_api_grant` for `secrets`, which is intended.
- **`astro build` runs out of memory on Windows** (4 GB heap, exit 134) in the "Generating compute
  bundle" step of adapter 1.0.1. The adapter traces dependencies with `@vercel/nft` using the disk root
  (`C:\`) as `base`. `dev` is not affected. To see whether it happens on Linux, CI runs `npm run build` in a separate
  job. If it fails there too, it blocks the Phase 6 deploy.
- **API routes prerendered by default.** With `output: "server"` and the adapter, once there are
  pages with `prerender = true`, endpoints without `export const prerender = false` receive an empty request
  (no headers or body) in `astro dev`. Now every endpoint declares it explicitly. The cause was not investigated.
- **`pgcrypto` from a migration:** `create extension if not exists pgcrypto schema extensions` works with
  the migrations role (it was the unverified point in §0.4).
- **`astro build` on Linux does pass** (`build` job of PR 1's CI): the memory problem is Windows-only.
- **Applied migrations are checksummed.** Editing a migration that was already applied (even just its comments) makes `local run` fail with `migration_failed` / `checksum_mismatch`. Locally, `aws amplifygen3 local reset --yes` drops the data and replays them. Once a migration has reached a cloud backend, never edit it: write a new one. (Hit on 2026-12-20 when translating the SQL comments to English; nothing had been deployed yet.)
