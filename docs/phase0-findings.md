# Fase 0 — Hallazgos

Estado: `verificado` (con evidencia) · `plan B` · `pendiente`.

## 0.1 Herramientas — verificado (2026-12-19)

| Herramienta | Versión |
|---|---|
| AWS CLI | `aws-cli/2.44.5 Python/3.14.10 Windows/11 exe/AMD64` (winget `Amazon.AWSCLI`, instalación de usuario en `%LOCALAPPDATA%\Programs\Amazon\AWSCLIV2`) |
| Docker | 29.10.2 (daemon corriendo) |
| Node | v24.22.2 |

Salida de `aws amplifygen3 help`. Los subcomandos son: `access-control`, `app`, `backend`, `branch`, `cache`,
`create`, `db`, `deploy`, `deployment`, `domain`, `env`, `integration`, `local`, `logs`, `logs-config`,
`migration`, `network`, `rollback`, `telemetry`, `templates`, `var`.

Lo que dice la ayuda y todavía no se probó:
- `local`: "offline, no credentials" (init, run, migrations). La Fase 0 local no necesita cuenta de AWS.
- `create` crea la app en la nube y escribe `amplify.jsonc`. Necesita credenciales.
- `templates`: plantillas de mails de auth. Es un indicio de que hay envío de mails (lo responde la 0.5).
- `integration`: S3, DSQL, Bedrock, custom. **No usar** (restricción de Basic).
- `telemetry`: recolección anónima de uso. **Viene activada por defecto** (verificado en la 0.2). Se desactiva con
  `aws amplifygen3 telemetry disable` o con `AWS_AMPLIFY_TELEMETRY=0`.

## 0.2 `local init` y `local run` — verificado (2026-12-19)

`aws amplifygen3 local init --type fullstack --app fosforo-p0`, corrido en una carpeta vacía:
- No hace llamadas a la nube ni pide credenciales. Avisa que sin `package.json` o `index.html` el `deploy` va a fallar.
- Genera:
  - `amplify.jsonc`: `name`, entornos `production` y `preview` vacíos, y `backend.auth.emailAndPassword.enabled: true`.
    La auth está activa por defecto y es Better Auth (sin verificar el nombre: la config solo dice `auth`).
  - `amplify.local.json`: nombre del proyecto local con un sufijo aleatorio (`fosforo-p0-e609f6`). Está en `.gitignore`.
  - `.secrets/db_password`, también en `.gitignore`.
  - `migrations/`, vacía. Las migraciones van ahí como `migrations/*.sql`.
- No instaló paquetes porque no había `package.json`. Hay que repetir el init cuando exista la app Astro.

`aws amplifygen3 local run` usa la imagen `public.ecr.aws/k2e6k2x7/local` versión 1.2.1, verificada por firma
(`revocation_checked: false` sin credenciales). Levanta dos contenedores, todos ligados solo a `127.0.0.1`:

| Servicio | Puerto local |
|---|---|
| Gateway del backend (Data API `/rest/<tabla>`) | 3001 (→ 8443 en el contenedor) |
| Postgres (`postgresql://amplify_admin@localhost:5432/amplify`) | 5432 |
| Consola local | 54323 |
| Mailpit (atrapa mails), UI y SMTP | 8025 y 1025 |

- El comando termina después de levantar el stack: los contenedores quedan corriendo hasta `local stop`.
- **Acceso anónimo a la Data API:** header `apikey: hpk_v1.local` (la "publishable key"), con RLS aplicada.
- **`service_role`:** request firmado con SigV4, que se saltea RLS. En local cualquier credencial firma.
- Existe Mailpit, así que el backend envía mails de auth. En local se pueden leer por su API, lo que
  sirve para que los pipelines verifiquen cuentas (lo confirma la 0.5).
## 0.4 Base local y permisos del rol anónimo — verificado (2026-12-19)

**Postgres 17.12** (`x86_64-amazon-linux-gnu`). Extensiones disponibles sin instalar: `pgcrypto` 1.3,
`uuid-ossp`, `pg_stat_statements`.

- **`pgcrypto`:** `amplify_admin` lo puede instalar con `create extension pgcrypto schema extensions`
  (probado dentro de una transacción con rollback). Un ID de 128 bits en base64url sale así:
  `rtrim(translate(encode(extensions.gen_random_bytes(16),'base64'),'+/','-_'),'=')`, y da 22 caracteres.
  → **Plan A para los IDs: en SQL.** Sin verificar: que el rol que corre las migraciones
  (`amplify_migration`, `NOINHERIT`) también pueda instalarlo. Se ve en la primera migración real.

**Roles** (estilo PostgREST). `authenticator` entra a la base y cambia a `anon`, `authenticated` o
`service_role`. `service_role` y `amplify_admin` tienen `BYPASSRLS`.

**Helpers de auth** en el esquema `auth`: `auth.uid()` (text), `auth.role()`, `auth.email()` y `auth.jwt()`.
La plantilla de migración usa `owner_id text default auth.uid()` y políticas
`(select auth.uid()) = owner_id`. → RLS ve directamente al usuario de la sesión. Falta probarlo con un
usuario real en la 0.5.

**Lo que hace la plataforma sola:**
- Event triggers en `ddl_command_end`. `amplify_auto_enable_rls` activa RLS en cada tabla nueva.
  `amplify_views_security_invoker` pone las vistas como `security_invoker`. Además hay uno que rechaza
  nombres de esquema reservados.
- Privilegios por defecto en `public`: las tablas, secuencias y funciones nuevas le dan permisos solo a
  `service_role` y `amplify_admin`. **Ni `anon` ni `authenticated` reciben nada**, ni siquiera `EXECUTE`
  de funciones, porque el `PUBLIC` está sacado de los privilegios por defecto.
- `local migration apply` avisa (`no_api_grant`) cuando una tabla no tiene grants para la API. Es
  informativo y no falla.

**Prueba de la Data API** con la migración descartable `probe_anon_execute`: una tabla sin grants, una
función `SECURITY DEFINER` con `grant execute ... to anon`, y otra función sin grant.

| Request | Resultado |
|---|---|
| anon `GET /rest/probe_secrets` | **401** `42501 permission denied for table` |
| anon `POST /rest/rpc/probe_status` | **200** `1`: la función lee la tabla con los permisos de su dueño |
| anon `GET /rest/rpc/probe_status?p_id=a` | 200. PostgREST permite GET en funciones `stable`; las volátiles solo van por POST |
| anon `POST /rest/rpc/probe_hidden` (sin grant) | **401** `permission denied for function` |
| anon `probe_whoami` | `current_user = anon`, `auth.uid() = null`, `auth.role() = anon` |
| sin `apikey` | 401 `invalid_credential` |
| `service_role` (SigV4) `GET /rest/probe_secrets` | 200 con las filas: se saltea grants y RLS |
| anon `GET /rest/` | 200: el esquema OpenAPI es público y lista las funciones expuestas |

→ **Plan A confirmado: el rol anónimo se puede limitar a `EXECUTE` de funciones puntuales.** No hace
falta cerrar la Data API.

Consecuencias de diseño:
- Toda función nueva necesita su `grant execute ... to anon/authenticated` explícito. Sin el grant, la
  API devuelve 401, así que conviene un test por función.
- `reveal_secret` y `burn_secret` tienen que ser `volatile` (el default) para que no se puedan llamar por GET.
- Los nombres de las funciones públicas quedan visibles en `/rest/`. No es un problema, porque el repo
  es público.
- La Data API devuelve **401** donde el spec esperaba 403 o 404. Si el SSR pasa respuestas de la Data API
  tal cual, hay que traducir los códigos. Esto se decide en la Fase 3.
