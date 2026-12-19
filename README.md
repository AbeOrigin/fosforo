# Fósforo

Bóveda de secretos efímeros zero-knowledge, open source. El texto se cifra con AES-256-GCM en el navegador; el servidor solo guarda ciphertext e IV, y la clave viaja únicamente en el fragmento de la URL.

En desarrollo. Ver [docs/SPEC.md](docs/SPEC.md) y el plan en [docs/PLAN.md](docs/PLAN.md).

## Levantar en local

Hace falta:

- Node 24
- Docker corriendo
- AWS CLI v2 con `aws amplifygen3`. Viene desde la versión 2.44; se comprueba con `aws amplifygen3 help`.

No hace falta una cuenta de AWS: todo el backend corre en contenedores.

```bash
npm ci
aws amplifygen3 local run
```

`local run` hace cuatro cosas:

1. Levanta el backend: Data API y auth en `http://localhost:3001`, Postgres en `5432`, consola en `http://localhost:54323` y Mailpit en `http://localhost:8025`.
2. Aplica las migraciones de `migrations/`.
3. Crea `.secrets/` y `amplify.local.json`, que no se versionan.
4. Arranca Astro en `http://localhost:4321`.

`Ctrl+C` corta Astro. `aws amplifygen3 local stop` apaga todo.

Para no mandar telemetría al CLI, exportá `AWS_AMPLIFY_TELEMETRY=0` (o corré `aws amplifygen3 telemetry disable` una vez).

### Probar con Ultraman

Los tests de API son pipelines de [Ultraman](https://ultraman-app.github.io/) en `ultraman/`. Con la app levantada:

```bash
ultraman run smoke --env local
```

El CI corre lo mismo en cada PR (`.github/workflows/ci.yml`) y nunca deploya.

## Licencia

[AGPL-3.0](LICENSE)
