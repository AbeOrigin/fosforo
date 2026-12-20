# Fósforo

Open source, zero-knowledge vault for ephemeral secrets. Text is encrypted with AES-256-GCM in the browser; the server only stores the ciphertext and IV, and the key travels only in the URL fragment.

Work in progress. See [docs/SPEC.md](docs/SPEC.md) and the plan in [docs/PLAN.md](docs/PLAN.md).

## Running locally

You need:

- Node 24
- Docker running
- AWS CLI v2 with `aws amplifygen3`. It ships since version 2.44; check with `aws amplifygen3 help`.

You don't need an AWS account: the whole backend runs in containers.

```bash
npm ci
aws amplifygen3 local run
```

`local run` does four things:

1. Starts the backend: Data API and auth at `http://localhost:3001`, Postgres on `5432`, console at `http://localhost:54323` and Mailpit at `http://localhost:8025`.
2. Applies the migrations in `migrations/`.
3. Creates `.secrets/` and `amplify.local.json`, which are not versioned.
4. Starts Astro at `http://localhost:4321`.

`Ctrl+C` stops Astro. `aws amplifygen3 local stop` shuts everything down.

To stop the CLI from sending telemetry, export `AWS_AMPLIFY_TELEMETRY=0` (or run `aws amplifygen3 telemetry disable` once).

### Testing with Ultraman

The API tests are [Ultraman](https://ultraman-app.github.io/) pipelines in `ultraman/`. With the app running:

```bash
ultraman run smoke --env local
```

CI runs the same on every PR (`.github/workflows/ci.yml`) and never deploys.

## License

[AGPL-3.0](LICENSE)
