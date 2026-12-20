# CLAUDE.md — Fósforo

> Provisional name: **Fósforo** (alternative: **Ultrahush**). Availability as of 2026-12-19:
> `fosforo.dev` free, GitHub org `fosforo-app` free, npm `fosforo` free.
> `ultrahush.dev` / `.app`, npm and GitHub `ultrahush` free. Confirm before publishing.

## What it is

Zero-knowledge ephemeral secrets vault, open source, on **AWS Amplify Gen 3**.
AES-256-GCM encryption 100 % in the browser; the server only stores ciphertext + iv.
The key travels only in the URL fragment.

## Why it exists (read before deciding anything)

1. **Real test bench for Ultraman** (https://ultraman-app.github.io/), the team's API testing
   tool (requests, pipelines, load tests, CLI, MCP, GitHub Action).
   The main goal is to discover where Ultraman needs improvements (UI, CLI, MCP, pipelines).
   Ultraman is NOT part of the app's code: it is the tool used to test it.
2. Learn Amplify Gen 3 by operating a real app on the **Basic plan ($0)**, ready to move to
   Pro ($20) without a redesign.

When you find something Ultraman cannot express or verify, write it down in
`docs/ultraman-findings.md` (what you wanted to test, what was missing, workaround used). That file
is as important a deliverable as the app.

## Hard constraints

- No dependencies on platforms that impose rules (lesson from a previous project blocked
  by Meta). Infrastructure tools (AWS, GitHub) are fine; third-party APIs that
  could cut us off are not.
- Everything must fit in Amplify Basic. Do not connect S3, Route 53, EC2 or other paid services.
- No manual content moderation.
- No static secrets with global privileges.

## Amplify Gen 3: verified facts (Dec. 2026)

- Launched at re:Invent on 2026-11-30. CLI: `aws amplifygen3` (inside AWS CLI v2).
  **Do not mix with Gen 2 syntax (`ampx`, Cognito, DynamoDB, AppSync) or Supabase syntax.**
- Stack: hosting + CDN, serverless PostgreSQL, Better Auth (Cognito optional), PostgREST-style
  Data API.
- All server code runs on **Node.js 24**, in **a single compute function**.
  SSR adapters: Next.js, Nuxt, Astro, SvelteKit; generic Node adapter for any HTTP server.
- Supports streaming responses. There are **no** WebSockets, cron, standalone functions, own storage,
  mobile SDKs or CDK escape hatch.
- Local backend with Docker/Finch and the same migrations as the cloud. Each Git branch has its own
  backend (its own database, users and keys). Default environments: `preview` and `production`.
- Regions: us-east-1, us-east-2, us-west-2, eu-west-1, eu-west-2, eu-north-1, ap-south-1,
  ap-southeast-2, ap-northeast-1. Use **us-east-1**.
- Git deploys only from GitHub/GitLab.

### Basic plan ($0/month) — limits that shape the design

| Resource | Basic |
|---|---|
| Compute (includes builds) | 5 vCPU-hours, 400 GB-hours of memory |
| CDN requests | 1 million |
| Transfer | 100 GB |
| Backend | 100 BCU-hours per backend, autoscales up to 1 BCU |
| Database | 2 GB-month per account, **1 GiB maximum per branch** |
| Apps / environments per app / backends | 25 / 2 / 2 |

- There is no overage on Basic: when you go over, **it pauses**, it does not charge.
- Past 1 M requests or 100 GB, **the site stops being served** until the next cycle.
- Backend idle for 5 min → sleeps (wakes in seconds, BCU not metered while asleep).
- Backend unused for **7 days → paused**; a request does not wake it: `aws amplifygen3 backend resume`.
- A branch that reaches 1 GiB **pauses the backend** and the monthly reset does not free it. **It cannot be resumed**:
  only by deleting the branch (data is lost) or moving to Pro. No prior warning. (Verified, see
  `docs/phase0-findings.md` §0.7.)
- Basic has no web ACLs or own firewall rules (rate limiting, geoblocking): that is Pro.
- CloudWatch Logs are billed separately above 5 GB/month: short retention, minimal logging.

## Project stack

- Astro in SSR mode with the Amplify Gen 3 adapter. Minimal client-side JS.
- PostgreSQL with versioned SQL migrations, RLS and `SECURITY DEFINER` functions.
- Bilingual Spanish / English interface from v1.
- API tests with Ultraman (`/ultraman`), unit tests for the encryption module.

## How to work

1. **Start with Phase 0 of `docs/SPEC.md`.** Inspect the real output of
   `aws amplifygen3 local init --type fullstack` and the types in `node_modules/@aws-amplifygen3/*`
   before writing code. Record the results in `docs/phase0-findings.md`.
2. All critical data logic (create, status, consume, burn, validate API key, purge) lives in
   SQL functions; the SSR only validates, limits and calls.
3. Every new endpoint ships with its Ultraman pipeline in the same PR.
4. Load and concurrency: always against the local environment. In the cloud, only the small manual test.
5. Mark any assumption about Amplify Gen 3 that has not been checked as "unverified".
6. Everything published to GitHub (code, comments, docs, commits, PRs, issues) is written in English. The user-facing Spanish UI strings in `src/i18n.ts` are the exception.

## Commands

```bash
aws amplifygen3 local init --type fullstack   # once
aws amplifygen3 local run                      # backend + local dev server
aws amplifygen3 deploy -e preview              # deploy to preview
aws amplifygen3 backend resume                 # reactivate paused backend
```
