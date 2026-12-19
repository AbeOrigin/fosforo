# Fósforo — Especificación de producto y arquitectura (v2)

Bóveda de secretos efímeros zero-knowledge. La v2 integra la spec original con el plan que
cierra los riesgos detectados al evaluarla contra Amplify Gen 3 Basic.

Leyenda: **[VERIFICAR]** = supuesto sobre Amplify Gen 3 no confirmado; se resuelve en la Fase 0.

---

## 1. Objetivo

Aplicación web open source (repo público en GitHub) para compartir texto sensible (contraseñas,
`.env`, tokens) mediante links autodestructivos, con dos objetivos simultáneos:

- **Producto real** en Amplify Gen 3 plan Basic ($0/mes), preparado para pasar a Pro ($20/mes)
  sin rediseñar.
- **Banco de pruebas real para Ultraman**: APIs limpias, reglas de seguridad verificables y
  concurrencia atómica, validadas end-to-end con pipelines versionados, load tests y CI.
  Los hallazgos sobre Ultraman se registran en `docs/ultraman-findings.md`.

## 2. Principio de seguridad central (zero-knowledge)

- Cifrado y descifrado 100 % en el navegador: AES-256-GCM con Web Crypto API.
- Clave de 256 bits aleatoria por secreto; IV de 96 bits nuevo por secreto.
- El backend recibe solo `ciphertext`, `iv` y configuración (lecturas, expiración).
- **Formato del link: `https://<host>/s#<id>.<clave>`**. Todo va en el fragmento, que el navegador
  nunca envía al servidor. Ni el ID aparece en logs de CDN. La página `/s` es 100 % estática.
- Tras leer el fragmento, `history.replaceState` lo borra de la barra y del historial.
- Sin scripts de terceros ni analytics. `Referrer-Policy: no-referrer`.
- El README documenta cómo auditar en DevTools que ni el texto plano ni la clave salen del navegador.

## 3. Stack y restricciones de plataforma

- **Infraestructura:** Amplify Gen 3 — PostgreSQL serverless (17.12, verificado en local), migraciones SQL
  versionadas, RLS, Data API estilo PostgREST, Better Auth.
- **Web:** Astro SSR con adaptador oficial de Amplify Gen 3. Páginas estáticas siempre que se pueda
  (home, `/s`, términos); SSR solo para la API.
- **Idiomas:** español / inglés desde la v1.
- **Región:** us-east-1.

Restricciones de Basic a respetar (ver tabla en `CLAUDE.md`):

- Cómputo de 5 vCPU-hora que **incluye builds** → sin deploys a la nube por PR.
- Backend que duerme a los 5 min → nada de polling ni health checks continuos.
- 1 GiB por rama de base, y llegar ahí **pausa el backend** → presupuesto estricto de almacenamiento.
- Sin firewall propio en Basic → anti-abuso implementado en la app.

## 4. Funcionalidades

### 4.1 Creación

| Modo | Lecturas | TTL máximo | Payload máximo | Requisitos |
|---|---|---|---|---|
| Anónimo | 1 a 5 | 24 h | 16 KB | Proof-of-work + rate limit |
| Autenticado | 1 a 50 | 7 días | 32 KB | Sesión Better Auth con **mail verificado** (D5) |
| API key | Igual que autenticado | | | Header `Authorization: Bearer <api key>` |

Al crear, el usuario recibe la URL completa para copiar una sola vez.

### 4.2 Consumo en dos pasos (protección contra previews)

- Abrir el link carga una página estática del CDN: **cero cómputo y cero base**. Los bots de preview
  (WhatsApp, Slack, Telegram, iMessage) no ejecutan nada más.
- El JS del navegador consulta el estado (`POST /api/secrets/status` con `{ id }` en el body):
  disponible, lecturas restantes y tiempo restante, sin ciphertext.
- Botón explícito "Revelar" → `POST /api/secrets/reveal` con `{ id }` → `ciphertext` + `iv` → descifrado en memoria.
- El ID nunca va en una URL de la API, así no queda en logs de CDN ni de cómputo (D1).
- Expirado, quemado o sin lecturas → `410 Gone` y mensaje claro.

### 4.3 Concurrencia y autodestrucción atómica

Una sola función SQL, una transacción:

```sql
UPDATE secrets SET reads_left = reads_left - 1
WHERE id = $1 AND reads_left > 0 AND expires_at > now()
RETURNING ciphertext, iv, reads_left;
-- si reads_left = 0: DELETE de la fila en la misma transacción
```

El `UPDATE` toma el lock de fila; los concurrentes esperan y reevalúan el `WHERE` al liberarse,
encuentran la fila borrada o en 0 y devuelven 0 filas → 410.

**Invariante:** 100 reveals simultáneos sobre un secreto de 1 lectura → exactamente un 200, 99 410,
cero 5xx y la fila no existe al final. Un secreto vencido devuelve 410 aunque siga guardado.

### 4.4 Panel del usuario autenticado

- Lista de secretos activos: solo metadata (ID, lecturas restantes, expiración, creación).
  Nunca ciphertext ni iv.
- "Quemar ahora" sobre secretos propios.
- API keys: crear con etiqueta (se muestra completa una sola vez), listar por prefijo, revocar.

### 4.5 Purga de vencidos

Cron diario en GitHub Actions que llama a una RPC de purga dedicada (ver Fase 5). No se purga en
los endpoints de crear/revelar, para no ensuciar las mediciones p95 de los load tests.

### 4.6 Envío a amigos (después de la v1, sin diseñar)

Pedido del dueño (19/12/2026): con cuenta, mandarle un secreto (solo texto) a alguien de tu lista de
amigos, sin pasar un link. Puntos abiertos antes de construirlo:

- **Zero-knowledge sin link:** la clave ya no puede viajar en el fragmento. Hace falta cifrado de clave
  pública: cada cuenta tiene un par de claves generado en el navegador, el secreto se cifra con AES y la
  clave AES con la pública del amigo. Dónde vive la privada (envuelta con la contraseña, o por
  dispositivo) define qué pasa si alguien pierde la contraseña.
- **Amistad:** solicitud y aceptación, para que nadie reciba secretos de desconocidos (sin moderación).
- **Bandeja:** lista de secretos recibidos con la misma regla de lecturas y vencimiento.
- **Sin WebSockets en Gen 3:** la bandeja se consulta al abrirla, no hay aviso en vivo.

La interfaz ya lo prevé: el header tiene lugar para el acceso a la cuenta y crear es una secuencia de
pasos a la que se suma "¿A quién?" (link o amigo).

## 5. Seguridad y control de acceso

- **IDs:** 128 bits aleatorios en base64url, generados en servidor.
- **Límites en la base**, no solo en el SSR:

```sql
CHECK (owner_id IS NOT NULL OR (
  reads_left <= 5
  AND expires_at <= created_at + interval '24 hours'
  AND octet_length(ciphertext) <= 16384 + 16))
-- más CHECK general: reads_left BETWEEN 0 AND 50, TTL <= 7 días, ciphertext <= 32768 + 16
-- (0 y no 1: la última lectura deja la fila en 0 antes del DELETE; el mínimo de 1 al crear lo valida
--  create_secret. Verificado en la Fase 0, ver phase0-findings.md §0.8)
```

- **RLS y permisos:**
  - Rol anónimo: sin acceso a tablas; solo `EXECUTE` sobre las funciones públicas (verificado en local, §0.4).
  - Autenticados: `GRANT SELECT` solo sobre columnas de metadata, política `owner_id = usuario actual`;
    `DELETE` solo de filas propias. Nunca `ciphertext`/`iv` vía Data API.
  - Funciones `SECURITY DEFINER` con `SET search_path` fijo y `EXECUTE` solo para quien lo necesita.
- **API keys:** formato `fosforo_<prefijo 8>_<32 bytes aleatorios>`, se guarda SHA-256 (alta entropía,
  no requiere bcrypt), búsqueda por prefijo, `revoked_at`, `last_used_at`.
- **Contenido:** se muestra con `textContent`, nunca como HTML. CSP estricta (`default-src 'self'`,
  sin inline scripts, `frame-ancestors 'none'`). Página de términos y botón "Reportar" que envía solo el ID.

## 6. Anti-abuso y almacenamiento

El riesgo principal: llenar 1 GiB pausa el backend en Basic, y alcanzan ~65.000 secretos anónimos de 16 KB.

1. **Presupuesto de payload de 400 MB** (el resto del GiB queda para índices y filas muertas: `DELETE`
   no achica el archivo). Tabla `storage_usage` de **una sola fila** que suma y resta bytes en la misma
   transacción de cada alta y baja. Eso pone en fila todas las altas y bajas; alcanza a esta escala (D4),
   y si algún día hace falta, se reparte en N filas. Creación anónima cortada al 60 % del presupuesto; autenticada al 85 %. → `503` + `Retry-After`.
2. **Tope horario global de anónimos** con la invariante
   `tope_por_hora × 16 KB × 24 h ≤ presupuesto anónimo`. Con 500/hora, máximo ~190 MB anónimos vivos.
3. **Rate limit por IP sin guardar IPs:** clave = HMAC(IP, sal diaria rotativa). Anónimos: 10
   creaciones/hora. Consumo: 60/minuto (frena enumeración). Header confiable de IP detrás del CDN: [VERIFICAR] en el primer deploy (Fase 6); plan B: rate limit solo global.
   **El contador vive en memoria del SSR**, sin escrituras a la base (D3). El techo: con N instancias, el
   límite real es N veces más alto. Lo acotan el tope global (punto 2) y el presupuesto (punto 1), que sí
   están en la base.
4. **Proof-of-work sin estado** para crear en modo anónimo: el servidor firma con HMAC
   (nonce, timestamp, dificultad, hash de IP), no escribe en la base, vence a los 2 min,
   el navegador tarda 1-2 s en resolverlo.
5. **Throttle en memoria en el SSR** que descarta antes de tocar la base.
6. **Kill switch** por variable de entorno: `ANON_CREATE=off`, `READ_ONLY=on`.
7. **Riesgo residual documentado:** sin el WAF de Pro, un ataque distribuido no se frena del todo.
   Disparador para pasar a Pro.

## 7. API

| Endpoint | Respuestas |
|---|---|
| `GET /api/pow` | 200 desafío firmado |
| `POST /api/secrets` | 201 / 401 / 422 / 429 / 503 |
| `POST /api/secrets/status` `{ id }` | 200 metadata / 410 |
| `POST /api/secrets/reveal` `{ id }` | 200 / 410 / 429 |
| `POST /api/secrets/burn` `{ id }` | 204 / 403 / 404 |
| `GET /api/me/secrets` | 200 lista de metadata |
| `POST /api/keys` · `GET /api/keys` · `DELETE /api/keys/:id` | 201 / 200 / 204 |
| `POST /api/internal/purge` | 200 `{ deleted }` (token de purga) |

- Errores: `{ "error": { "code": "...", "message": "..." } }`.
- `Cache-Control: no-store` en toda la API. CORS cerrado.
- El ID de un secreto nunca va en la URL (D1); la quema también va por body, por consistencia.
- **`TEST_MODE`** (solo local y preview): TTL mínimo 2 s, dificultad de PoW 0, tabla `reveal_audit`,
  **sin rate limit de consumo por IP** (D2: el spike sale de una sola IP, y Ultraman agrupa 429 y 410 como 4xx).
  Si la app arranca con `TEST_MODE` en producción, lanza error y no levanta.

## 8. Fases de implementación

> El orden de trabajo y los criterios de salida vigentes están en `docs/PLAN.md`.

### Fase 0 — Verificación (1-2 días). Resultados en `docs/phase0-findings.md`

| Verificar | Plan B |
|---|---|
| Rol anónimo de la Data API limitable a `EXECUTE` de funciones | Cerrar Data API; el SSR conecta directo a Postgres con rol mínimo |
| Cómo ve RLS al usuario de Better Auth | Pasar `user_id` validado desde el SSR a funciones `SECURITY DEFINER` |
| Token Bearer de Better Auth para pipelines | Login en pipeline + extraer cookie de sesión del header |
| Envío de mails en Gen 3 (verificación de cuenta) | Login con GitHub vía Better Auth |
| Header con la IP real detrás del CDN | Sin IP confiable: rate limit solo global |
| Versión de Postgres y `pgcrypto` | IDs con `crypto.randomBytes` en Node |
| Consumo de vCPU de un build | Deploys solo al mergear a `main` |
| Si el subdominio `*.amplify.app` es elegible por nombre | Usar el que asigne |
| Si un request diario cuenta como actividad para la pausa de 7 días | Auto-resume en el cron (Fase 5) |
| Si el reporte de carga de Ultraman desglosa códigos de estado | `reveal_audit` + ticket para Ultraman |

### Fase 1 — Datos y SQL
Esquema, `CHECK`s, funciones (`create_secret`, `secret_status`, `reveal_secret`, `burn_secret`,
`validate_api_key`, `purge_expired`), RLS y grants.

### Fase 2 — Anti-abuso y almacenamiento
Sección 6 completa.

### Fase 3 — API y modo test
Sección 7 completa.

### Fase 4 — Suite de Ultraman y CI

Pipelines en `/ultraman`, todos con `finally:` que quema secretos y revoca claves; usuarios con email
aleatorio por corrida:

1. Lectura única: crear → estado → revelar 200 → revelar 410.
2. TTL: crear con 2 s → `wait` 3000 ms → revelar 410.
3. RLS: A crea y ve su metadata; A no lee ciphertext vía Data API; B no ve ni quema lo de A; A quema.
4. API keys: generar → crear secreto con la key → revocar → 401.
5. Spike: secreto de 1 lectura, arrival rate alto. 200 y 410 válidos, threshold de cero 5xx.
   Exactamente un 200: desglose de Ultraman si existe; si no, consulta a `reveal_audit` (`count = 1`).
6. Abuso: tope de payload (422), rate limit (429), presupuesto agotado (503).

Notas: Ultraman no permite scripts, así que los pipelines mandan un ciphertext fijo y opaco; el
cifrado real lo cubren los tests unitarios.

**CI (GitHub Actions, cada PR):** `aws amplifygen3 local run` en Docker → `ultraman-app/run-action`
→ reporte JUnit. Base nueva por corrida. Cero deploys a la nube por PR.

**Prueba en la nube:** workflow manual con 20 reveals concurrentes contra preview, una vez por release.

### Fase 5 — Operación en Basic

Cron diario (GitHub Actions):
1. Llama a `/api/internal/purge` con un token que solo puede ejecutar la purga.
2. Purga en lotes: `DELETE ... WHERE id IN (SELECT id FROM secrets WHERE expires_at < now()
   LIMIT 1000 FOR UPDATE SKIP LOCKED)` hasta vaciar o agotar el tiempo.
3. Si el backend responde pausado, `aws amplifygen3 backend resume` con rol OIDC limitado a eso.

Pasar a Pro si CDN o BCU superan el 70 % del cupo, o si hace falta el WAF.

### Fase 6 — Cliente y auditoría
Módulo de cifrado con tests unitarios, `replaceState`, sección de auditoría en el README.

**Orden:** 0 → (1 y 3 en paralelo) → 2 → 4 → 5 → 6. Estimación: 3-4 semanas a medio tiempo (sin medir).

## 9. Fuera de alcance v1

**Solo se comparte texto.** Sin archivos, imágenes ni binarios de ningún tipo, ni en v1 ni después
(decisión del dueño, 19/12/2026).

Pagos, mails de negocio, workspaces multi-equipo, auditoría avanzada,
contraseña secundaria sobre el link.

## 10. Criterios de aceptación

- Levanta de punta a punta con `aws amplifygen3 local run` y despliega sin errores en Basic.
- En DevTools, ni el texto plano ni la clave salen en ninguna request.
- Tests unitarios del módulo de cifrado.
- Compartir el link en apps de mensajería no consume el secreto.
- Todos los pipelines de Ultraman en verde local y en GitHub Actions.
- Spike local sobre secreto de 1 lectura: exactamente un 200, resto 410, cero 5xx.
- Llenar el presupuesto anónimo devuelve 503 sin pausar el backend.
- `docs/ultraman-findings.md` con los hallazgos sobre Ultraman.

## 11. Cuenta y costos

- Cuenta de AWS con **Paid plan** (el Free plan se cierra solo a los 6 meses), alerta de presupuesto
  de USD 1. Amplify asigna Basic por defecto.
- Costo esperado: $0. Lo único pago opcional es el dominio (`fosforo.dev`), comprado en un registrador
  externo con DNS propio (Route 53 se cobra aparte).
- Repo público → GitHub Actions sin costo.
