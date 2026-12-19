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

## 0.3 SDK y adaptador de Astro — verificado (2026-12-19)

Con un `package.json` presente, `local init --type fullstack` instala cuatro paquetes (todos en 1.0.0):
`@aws-amplifygen3/backend-client-js`, `auth-js`, `postgrest-js` y `db-js`. También agrega a `amplify.jsonc`
un bloque `deploy` con `npm ci`, `npm run build` y `output_directory: dist`. **No instala el adaptador
de Astro**: existe en npm como `@aws-amplifygen3/adapter-astro` 1.0.1 (peer `astro >=5`; la app de
prueba tiene Astro 7.5.2). Los READMEs no dicen nada: la documentación está en los `.d.ts`.

| Paquete | Para qué |
|---|---|
| `backend-client-js` | `createClient(url, publishableKey)` o `createClientFromEnv()`, que lee `AMPLIFY_BACKEND_URL` y `AMPLIFY_BACKEND_PUBLISHABLE_KEY`. Expone `.from()` y `.rpc()` (estilo supabase-js, por encima de `@supabase/postgrest-js`) y `.auth`. El mismo cliente es `anon` antes del login y `authenticated` después |
| `auth-js` | Better Auth del lado del cliente (`signUp.email`, `signIn.email`, `getSession`). Del lado del servidor: `createServerAuth` lee la sesión de las cookies del request (para el SSR) y `createServerAdmin` administra usuarios como `service_role` (listar, borrar, banear, revocar sesiones) |
| `postgrest-js` | El query builder |
| `db-js` | Credenciales cortas de Postgres para un driver directo (`pg` o `postgres.js`). Es el camino del plan B si alguna vez hace falta salir de la Data API |

- `service_role` desde el servidor: `createClient(url, { awsCredentialsProvider })`, con SigV4 y sin key.
  En local firma con credenciales de mentira.
- Modos de sesión: `cookie` (backend en el mismo host) o `token` (en otro host, por header). En Node
  conviene `authMode: 'token'` con `sessionStore: 'memory'`.
- `auth.locale` hace que los mails y los errores de auth salgan en `es` o `en`. Sirve para el bilingüe.

## 0.5 Better Auth — verificado en local (2026-12-19)

Probado de dos formas: con el SDK desde Node, registrando cada request HTTP, y a mano con `curl`,
como lo va a hacer Ultraman.

**Flujo HTTP para los pipelines** (todos los requests llevan `apikey: <publishable key>`):
1. `POST /auth/sign-up/email` `{email, password, name}` → 200 con `{token, user}` y
   `set-cookie: amplifygen3.session_token=...` (7 días, HttpOnly). Entra directo: `autoSignIn` viene en true.
2. `POST /auth/sign-in/email` `{email, password}` → igual que el paso 1.
3. `GET /auth/token` con la sesión en `Cookie: amplifygen3.session_token=...` o en el header
   `x-amplifygen3-session: amplifygen3.session_token=...` → `{ "token": "<JWT>" }`. No necesita `Origin`.
4. `Authorization: Bearer <JWT>` junto con la `apikey` en `/rest/*` → rol `authenticated`.

**El JWT:** ES256, dura **15 min** (900 s). Claims: `sub`, `email`, `email_verified`, `name`, `role`
(`authenticated`), `sid`, `iss`, `aud` (la URL del backend), `iat` y `exp`.
→ **Plan A: hay token Bearer.** Ultraman puede extraer `token` del JSON del paso 3 y no necesita la cookie.
Hay que ver si Ultraman sabe extraer un valor de `set-cookie` o del body del paso 1; si no, se anota en findings.

**RLS:** con el Bearer, `auth.uid()` devuelve el `id` del usuario de Better Auth y `current_user` es
`authenticated`. → **Plan A: RLS ve directamente al usuario** con `owner_id text default auth.uid()`.

**Errores:**
- Bearer sin `apikey` → 401 `invalid_credential`.
- Bearer inválido → 401 `bearer token not accepted`.
- `Authorization: Bearer ` vacío → se trata como `anon`.

**Diferencias del entorno local** (la nube no se probó):
- Después de `POST /auth/sign-out`, **el JWT sigue sirviendo en local** hasta que vence. Según los tipos
  del SDK, el backend desplegado lo rechaza cuando la sesión deja de existir.
- El rate limit de los endpoints de auth está **apagado en local** y **prendido en la nube** (dice el schema).
  Los pipelines que crean usuarios en preview lo van a sentir.

**Mails** (config en `auth-config.schema.json` del CLI):
- Por defecto **no se manda ningún mail**: `emailVerified: false`, y se puede iniciar sesión igual.
  Mailpit quedó con 0 mensajes.
- `emailAndPassword.requireEmailVerification: true` obliga a verificar antes de iniciar sesión y manda el
  mail en el registro. `emailVerification.sendOnSignUp` y `sendOnSignIn` lo controlan por separado.
- `platform.customEmail.smtp` es para usar un proveedor propio, y es opcional. Eso sugiere que la nube
  tiene un remitente propio de la plataforma. **Sin verificar**, y sin datos de su cuota.
- También están disponibles magic link, email OTP, passkeys, 2FA, OAuth (GitHub y genéricos) y páginas
  de login hospedadas (`platform.hostedUi`, apagadas por defecto).

## 0.8 Spike con Ultraman contra local — verificado (2026-12-19)

Prueba con una migración descartable: `probe_create` (1 lectura) y `probe_reveal`, que hace el
`UPDATE … RETURNING` de la §4.3, el `DELETE` cuando queda en 0, y `raise sqlstate 'PT410'` cuando no
hay fila. Load test de Ultraman: `before` crea el secreto, y el escenario `rate: 100` por 1 s revela.

| Corrida | Iteraciones | 2xx | 4xx | 5xx |
|---|---|---|---|---|
| Ultraman 1.1.1, `rate: 100, for: 1s` | 53 | 1 | 52 | 0 |
| Ultraman 1.1.1, salto a 100/s y 1 s sostenido | 97 | 1 | 96 | 0 |
| Ultraman 1.11.0, igual que la anterior | 96 | 1 | 95 | 0 |
| Ultraman 1.12.0, igual que la anterior | 98 | 1 | 97 | 0 |

→ **La invariante se cumple en local**, y la fila no existe al final.
→ **El reporte de Ultraman desglosa los códigos por clase y por paso**, pero no permite exigirlos con
un threshold. Hace falta un rodeo: leer el `--json` en el CI o usar `reveal_audit`. Detalles en
`docs/ultraman-findings.md` (U1 a U5).

**Verificar desde el servidor** (la idea del dueño): cada reveal exitoso se anota en una tabla de
auditoría, y un bloque `after` del load test le pregunta al servidor cuántos hubo.
- La consulta funciona: `reveals = 1` y la fila no existe.
- Pero Ultraman **no falla la corrida** cuando un assert del `after` falla (U7): exit 0, JUnit sin fallas.
- → Para el CI, la cuenta del servidor (`reveal_audit` en `TEST_MODE`) más un script de una línea que lea
  el `--json` es el control que de verdad puede fallar. El `after` queda como evidencia visible en el reporte.

Otros hallazgos de esta prueba:
- **Error en el spec:** el `CHECK reads_left BETWEEN 1 AND 50` de la §5 hace fallar la última lectura,
  porque el `UPDATE` deja la fila en 0 antes del `DELETE` (error `23514`, HTTP 400). Tiene que ser
  `BETWEEN 0 AND 50`, con el mínimo de 1 validado en `create_secret`. Corregido en el spec.
- **La Data API puede devolver 410:** `raise sqlstate 'PT410'` sale como `HTTP 410` con
  `{"code":"PT410"}`. Así el reveal podría ir directo a la Data API sin pasar por el SSR. Queda para D1
  y la Fase 3.
- **Una función `volatile` llamada por GET devuelve 503 `DB_UNAVAILABLE`**, con un mensaje engañoso
  ("Aurora failover"). Igual no se ejecuta, que es lo que importa, pero el código confunde.
- **La Data API no manda `Cache-Control: no-store`.** Si se la usa directo, el `no-store` de la §7 no se cumple solo.

## 0.7 Pausa por inactividad y por almacenamiento — plan B (2026-12-19)

Fuentes: la ayuda de `aws amplifygen3 backend resume` y la documentación oficial
([backend-capacity](https://docs.aws.amazon.com/amplify/latest/userguide/backend-capacity.md),
[pricing](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.md)).

**Inactividad:**
- En Basic, el backend se pausa "after 7 days of inactivity". Está documentado.
- **Qué cuenta como actividad: no está documentado.** No se sabe si cuentan los requests a `/rest` y
  `/auth`, las conexiones a la base, los deploys o las llamadas del CLI. `aws amplifygen3 app get` muestra
  un campo "Last used", pero no está definido.
- Un backend pausado no atiende requests, y un request no lo reanuda. Se reanuda solo con
  `aws amplifygen3 backend resume` (corre en segundo plano; `app get` muestra `READY` cuando terminó).
  No hay comando para pausar.
- La siesta de 5 minutos es otra cosa: el próximo request la despierta en segundos.

→ **Plan B, como prevé el spec:** el cron diario (Fase 6) hace la purga y además consulta
`aws amplifygen3 app get`. Si el backend está pausado, corre `backend resume`, con un rol OIDC limitado a
`app get` y `backend resume`. Pendiente para el primer deploy: hacer un request diario y ver si mueve
"Last used". Si lo mueve, el resume casi nunca va a hacer falta.

**Almacenamiento: más grave de lo que decía el CLAUDE.md:**
- La pausa salta cuando una rama llega a **1 GiB** en Basic (10 GiB en Pro). El cupo en GB-mes (1 por rama,
  2 por cuenta) no pausa: lo que pausa es el tamaño.
- **Un backend pausado por almacenamiento no se puede reanudar** (lo dice el CLI). Las únicas salidas son
  **borrar la rama**, o sea perder todos los datos, o **pasar a un plan con más límite** y después correr
  `backend resume`. El reset mensual no lo libera.
- No está documentado si se pueden borrar datos con el backend pausado. Hay que asumir que no.
- Tampoco hay aviso antes de la pausa (ni mail ni eventos), ni una métrica documentada del tamaño de la base por rama.

→ **Consecuencia de diseño:** llegar a 1 GiB en producción obliga a borrar la rama o a pasar a Pro.
El presupuesto de 400 MB de la §6 (que corta las altas al 60 y al 85 %) **no es opcional**. Además,
la app tiene que medir su propio tamaño: `pg_database_size` o `pg_total_relation_size` desde
`storage_usage` o el cron, porque la plataforma no lo avisa. Lo sumo a la Fase 5.

**Otras pausas en Basic:**
- **BCU-horas** (100 por backend y por mes): pausa el backend hasta el día 1 (UTC). Después hay que correr
  `backend resume`, porque no vuelve solo.
- **vCPU-hora y memoria de cómputo:** no pausa el backend. Frena el SSR y los builds hasta el reset.
- **1 M de requests de CDN o 100 GB de transferencia:** deja de servir el sitio, no el backend, hasta el
  próximo ciclo.

**Decidido (D5):** se exige verificar el mail. Los pipelines leen el mail de Mailpit
(`GET :8025/api/v1/messages`) y siguen el link. Que Ultraman pueda encadenar eso se prueba en la Fase 7.

## 0.9 Decisiones — cerrado (2026-12-19)

D1 a D5 están en `docs/PLAN.md` y aplicadas al spec (§4.1, §4.2, §6, §7).

## Estado de la Fase 0

| Punto del spec | Estado | Dónde |
|---|---|---|
| Rol anónimo limitado a `EXECUTE` | verificado (plan A) | §0.4 |
| RLS ve al usuario de Better Auth | verificado (plan A) | §0.5 |
| Token Bearer para los pipelines | verificado (plan A) | §0.5 |
| Envío de mails (verificación de cuenta) | local verificado (Mailpit); nube **pendiente** | §0.5, Fase 6 |
| Header con la IP real detrás del CDN | **pendiente**, necesita deploy; plan B: límite solo global | Fase 6 |
| Postgres y `pgcrypto` | verificado: 17.12, IDs en SQL | §0.4 |
| vCPU de un build | **pendiente**, necesita deploy; ya se decidió deployar solo al mergear | Fase 6 |
| Subdominio `*.amplify.app` por nombre | **pendiente**, necesita deploy | Fase 6 |
| Un request diario evita la pausa de 7 días | no documentado → plan B: resume en el cron | §0.7 |
| El reporte de carga de Ultraman desglosa códigos | por clase sí, exigirlos no → `reveal_audit` + script | §0.8, `ultraman-findings.md` |
| Instancias de la función de cómputo | **pendiente**, necesita deploy; D3 ya asume el peor caso | Fase 6 |

Todo lo que se podía resolver en local está cerrado. Los pendientes necesitan un deploy a la nube y
pasan a la Fase 6, cada uno con su plan B decidido, así que no bloquean las Fases 1 a 5.

## Hallazgos durante la Fase 1 (2026-12-19)

- **`local init` con el adaptador instalado** escribe `output_directory: ".amplify"` en `amplify.jsonc` (sin el
  adaptador escribía `dist`). `local run` arranca el dev server con `npm run dev -- --port 4321` y le pasa
  `AMPLIFY_BACKEND_URL` y `AMPLIFY_BACKEND_PUBLISHABLE_KEY`. El primer `local run` aplicó las migraciones y
  avisó `no_api_grant` por `secrets`, que es lo buscado.
- **`astro build` se queda sin memoria en Windows** (heap de 4 GB, exit 134) en el paso "Generating compute
  bundle" del adaptador 1.0.1. El adaptador traza las dependencias con `@vercel/nft` usando como `base` la raíz
  del disco (`C:\`). El `dev` no se ve afectado. Para ver si pasa en Linux, el CI corre `npm run build` en un
  job aparte. Si también falla ahí, bloquea el deploy de la Fase 6.
- **Rutas de la API prerenderizadas por defecto.** Con `output: "server"` y el adaptador, una vez que hay
  páginas con `prerender = true`, los endpoints sin `export const prerender = false` reciben un request vacío
  (sin headers ni body) en `astro dev`. Ahora cada endpoint lo declara explícito. No se investigó la causa.
- **`pgcrypto` desde una migración:** `create extension if not exists pgcrypto schema extensions` funciona con
  el rol de las migraciones (era el punto sin verificar de la §0.4).
- **`astro build` en Linux sí pasa** (job `build` del CI del PR 1): el problema de memoria es solo de Windows.
