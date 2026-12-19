# Fósforo — Plan de trabajo por fases

Cada fase termina con **criterios de salida binarios**: se cumplen o no, y cualquiera puede
comprobarlos corriendo algo. Una fase no está cerrada hasta que todos sus criterios están en verde,
`docs/ultraman-findings.md` está actualizado con lo que apareció en ella, y está mergeada a `main`.

Complementa la §8 de `docs/SPEC.md`: mismas piezas, pero ordenadas en cortes verticales para tener
algo que funcione de punta a punta lo antes posible, y con las partes que la §8 no asignaba a nadie
(UI, Better Auth, despliegue). Mapeo a la §8 en la columna "Spec".

Sin estimaciones de tiempo: no hay datos todavía. Tamaño relativo: S < M < L.

| # | Fase | Spec | Tamaño | Depende de |
|---|---|---|---|---|
| 0 | Verificación de plataforma y decisiones | F0 | M | — |
| 1 | Esqueleto que camina | — | S | 0 |
| 2 | Núcleo SQL | F1 | M | 1 |
| 3 | API anónima mínima + suite base de Ultraman | F3, F4 | M | 2 (contratos) |
| 4 | Cliente web: cifrado, páginas, i18n | F6 | M | 3 (puede arrancar en paralelo con 2) |
| 5 | Anti-abuso y presupuesto de almacenamiento | F2, F4 | L | 3 |
| 6 | Primer despliegue: MVP anónimo en producción | F5 | M | 4, 5 |
| 7 | Cuentas, panel y API keys | F1, F3, F4 | L | 6 |
| 8 | Cierre de v1 | F6, §10 | S | 7 |
| 9 | Amigos: mandar secretos sin link (post-v1, §4.6) | §4.6 | L | 8 |

Orden: 0 → 1 → 2 → 3 → (4 y 5 en paralelo) → 6 → 7 → 8 → 9. La 4 puede empezar con el módulo de
cifrado apenas cierra la 1, porque no depende del backend.

---

## Decisiones (tomadas el 19/12/2026, ya aplicadas al spec)

| # | Problema | Decisión |
|---|---|---|
| D1 | La §2 dice que el ID no llega a los logs, pero `GET /api/secrets/:id` lo ponía en la ruta. | **El ID va en el body:** `POST /api/secrets/status`, `/reveal` y `/burn` con `{ id }`. |
| D2 | El rate limit de consumo (60/min por IP) rompe el spike de Ultraman, que sale de una sola IP. | **`TEST_MODE` apaga el rate limit de consumo.** En producción sigue. |
| D3 | No decía dónde se guarda el contador del rate limit por IP. | **En memoria del SSR.** Techo: es por instancia. Lo acotan el tope global y el presupuesto, que están en la base. |
| D4 | `storage_usage` como una sola fila pone en fila todas las altas y bajas. | **Se acepta**, con un comentario `ponytail:` que diga el techo. |
| D5 | ¿Hay que verificar el mail para tener cuenta? | **Sí.** `requireEmailVerification: true`. Los pipelines leen el mail en Mailpit. Falta confirmar el envío en la nube (Fase 6). |

---

## Fase 0 — Verificación de plataforma y decisiones

**Objetivo:** reemplazar cada **[VERIFICAR]** del spec por un hecho o por su plan B, y cerrar D1–D4.

**Tareas**
- `aws amplifygen3 local init --type fullstack` en una carpeta descartable. Inspeccionar la
  estructura que genera y los tipos de `node_modules/@aws-amplifygen3/*`.
- Resolver las 10 filas de la tabla de la Fase 0 del spec (Data API anónima, RLS con Better Auth,
  Bearer token, mails, IP real, Postgres/`pgcrypto`, vCPU por build, subdominio, pausa de 7 días,
  desglose de códigos en el reporte de carga de Ultraman).
- Averiguar si la función de cómputo escala a más de una instancia. Lo necesitan D3 y el throttle en memoria.
- Crear `docs/ultraman-findings.md` con su formato: qué se quería probar, qué faltó, workaround.

**Hecho cuando**
- [ ] `docs/phase0-findings.md` tiene las 10 filas, más la de instancias, cada una con estado
      `verificado` o `plan B`, la evidencia (comando y salida, o enlace a la doc) y qué fases cambian.
- [ ] D1–D4 están decididas y la §2/§7 del spec reflejan la decisión.
- [ ] Ningún **[VERIFICAR]** del spec queda sin respuesta en `phase0-findings.md`.
- [ ] Existe `docs/ultraman-findings.md`.

**Desglose**

| # | Tarea | Hecho cuando |
|---|---|---|
| 0.1 | Instalar AWS CLI v2 con `amplifygen3`, y Docker o Finch | `aws amplifygen3 --version` responde |
| 0.2 | `local init --type fullstack` en una carpeta descartable | La estructura y los comandos quedan anotados en `phase0-findings.md` |
| 0.3 | Leer los tipos de `@aws-amplifygen3/*` (Data API, auth, adaptador Astro) | Notas sobre roles, sesión y adaptador |
| 0.4 | Base local: versión de Postgres, `pgcrypto`, rol anónimo limitado a `EXECUTE` | Salida de `select version()` y una prueba de grant |
| 0.5 | Better Auth: usuario en RLS, token Bearer, mails | Cada punto queda como `verificado` o `plan B`, con evidencia |
| 0.6 | Deploy de prueba a `preview` (**lo dispara el dueño**, gasta vCPU) | vCPU del build, header de IP, subdominio e instancias medidos |
| 0.7 | Pausa de 7 días: si un request diario cuenta como actividad | Respuesta de la doc, o plan B: auto-resume en el cron |
| 0.8 | Carga chica de Ultraman contra local | Anotado si el reporte desglosa códigos de estado |
| 0.9 | Decidir D1–D4 (**con el dueño**) y actualizar el spec | Las §2 y §7 reflejan las decisiones |
| 0.10 | Crear `docs/ultraman-findings.md` | Existe, con el formato definido |

**Planes B que cambian fases posteriores** (anotar cuál aplica):
- Data API no limitable → en la Fase 2 el SSR conecta directo a Postgres con un rol mínimo, sin grants a `anon`.
- Sin token Bearer de Better Auth → en la Fase 7 los pipelines extraen la cookie de sesión.
- Sin envío de mails → en la Fase 7 el login es con GitHub vía Better Auth.
- Sin IP confiable → en la Fase 5 el rate limit es solo global.

## Fase 1 — Esqueleto que camina

**Objetivo:** la cadena completa funcionando con lo mínimo: Astro SSR, el backend local, una
migración, un endpoint, un pipeline de Ultraman y el CI.

**Tareas**
- Proyecto Astro SSR con el adaptador de Amplify Gen 3, y `/s` como página estática vacía.
- Primera migración SQL (tabla `secrets` vacía), aplicada por `aws amplifygen3 local run`.
- Un endpoint real que no necesita más que la tabla, por ejemplo el estado de un secreto, que devuelve 410 en formato de error JSON.
- `/ultraman/smoke`: un pipeline que pega a ese endpoint y espera el 410.
- Workflow de GitHub Actions en cada PR: backend local en Docker → `ultraman-app/run-action` → reporte JUnit.
  El repo es público, así que no consume cuota; igual va sin artifacts (`cache` si hace falta pasar archivos).

**Desglose**

| # | Tarea | Hecho cuando |
|---|---|---|
| 1.1 | Astro SSR con el adaptador de Gen 3; home y `/s` estáticas | `local run` sirve las dos páginas |
| 1.2 | Migración `001` con la tabla `secrets` | La tabla existe tras `local run` sobre una base limpia |
| 1.3 | Endpoint de estado | Un `curl` a un ID inexistente devuelve 410 con `{ "error": {...} }` |
| 1.4 | Pipeline `/ultraman/smoke` | Pasa en local |
| 1.5 | Workflow de CI en cada PR | El PR muestra el check en verde y el reporte JUnit |
| 1.6 | Sección del README para levantar en local | Un clon limpio levanta siguiendo solo el README |

**Hecho cuando**
- [ ] `aws amplifygen3 local run` levanta desde un clon limpio siguiendo solo el README.
- [ ] El pipeline smoke pasa en local y en un PR, y el reporte JUnit aparece en el run.
- [ ] El CI no hace ningún deploy a la nube.

## Fase 2 — Núcleo SQL

**Objetivo:** toda la lógica crítica de datos en funciones SQL, con sus límites en la base.

**Tareas**
- Primera tarea: fijar las firmas de las funciones (`create_secret`, `secret_status`,
  `reveal_secret`, `burn_secret`, `purge_expired`) en `docs/SPEC.md` o en un comentario de la
  migración. La Fase 3 depende de esas firmas, no de la implementación.
- Esquema de `secrets` con los `CHECK` de la §5, IDs de 128 bits.
- Funciones `SECURITY DEFINER` con `SET search_path` fijo, y `EXECUTE` solo para quien lo necesita.
- `storage_usage` sumando y restando en la misma transacción de cada alta, baja, quema y purga (según D4).
- `purge_expired` en lotes con `FOR UPDATE SKIP LOCKED`.
- Un script de tests SQL que corre contra la base local (asserts en SQL, sin framework).

**Hecho cuando**
- [ ] Los `CHECK` rechazan: anónimo con 6 lecturas, TTL de 25 h o ciphertext de más de 16 400 bytes; cualquiera con 51 lecturas o TTL de 8 días.
- [ ] 100 `reveal_secret` concurrentes sobre un secreto de 1 lectura: exactamente una fila devuelta y la fila no existe al final.
- [ ] Un secreto vencido no se revela aunque siga en la tabla.
- [ ] `storage_usage` vuelve a 0 después de crear N secretos y consumirlos, quemarlos o purgarlos.
- [ ] El rol anónimo no puede hacer `SELECT` sobre `secrets` (o, con el plan B, la Data API está cerrada).
- [ ] El script de tests corre en el CI.

## Fase 3 — API anónima mínima y suite base de Ultraman

**Objetivo:** crear, consultar y revelar sin cuenta, probado por Ultraman. Todavía sin PoW ni rate limit.

**Tareas**
- `POST /api/secrets` (anónimo), estado y reveal (rutas según D1), formato de error de la §7,
  `Cache-Control: no-store`, CORS cerrado.
- Validación en el SSR: tamaño, lecturas y TTL dentro de los topes del modo anónimo → 422.
- `TEST_MODE`: TTL mínimo de 2 s, tabla `reveal_audit` y el ajuste del rate limit decidido en D2.
  Si arranca con `TEST_MODE` en producción, lanza error.
- Pipelines 1 (lectura única), 2 (TTL) y 5 (spike), todos con un `finally:` que quema lo que creó.

**Hecho cuando**
- [ ] Los pipelines 1, 2 y 5 pasan en local y en el CI.
- [ ] Spike local: exactamente un 200, el resto 410, cero 5xx (por el desglose de Ultraman, o con `count = 1` en `reveal_audit`).
- [ ] Arrancar con `TEST_MODE=on` y el entorno de producción hace fallar el arranque (lo comprueba un test).
- [ ] Toda respuesta de la API tiene `Cache-Control: no-store`.

## Fase 4 — Cliente web: cifrado, páginas e i18n

**Objetivo:** una persona puede crear y abrir un secreto desde el navegador.

**Tareas**
- Módulo de cifrado (AES-256-GCM con Web Crypto, clave e IV nuevos por secreto) con tests unitarios.
- Home con el formulario de creación y la URL `/s#<id>.<clave>` para copiar una vez.
- `/s` estática: lee el fragmento, `history.replaceState`, consulta el estado, botón "Revelar",
  descifra en memoria y muestra con `textContent`. Mensaje claro para el 410.
- Páginas en español e inglés.
- Headers: CSP estricta sin scripts inline, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`.

**Hecho cuando**
- [ ] Los tests unitarios del cifrado pasan: ida y vuelta, IV distinto en cada llamada, un ciphertext alterado falla.
- [ ] Flujo completo en local en el navegador, en los dos idiomas.
- [ ] En la pestaña Network de DevTools, ninguna request contiene el texto plano ni la clave (anotado con capturas en el PR).
- [ ] La barra de direcciones y el historial no conservan el fragmento después de abrir `/s`.
- [ ] La consola no muestra violaciones de CSP.

## Fase 5 — Anti-abuso y presupuesto de almacenamiento

**Objetivo:** que nadie pueda llenar el GiB y pausar el backend. Es requisito para salir a producción.

**Tareas** (sección 6 del spec)
- `GET /api/pow` y la verificación del PoW sin estado en la creación anónima.
- Rate limit por HMAC(IP, sal diaria), según D3 y el hallazgo de IP de la Fase 0.
- Tope horario global de anónimos y corte por presupuesto (60 % anónimo, 85 % autenticado) → 503 + `Retry-After`.
- Throttle en memoria en el SSR.
- Kill switch: `ANON_CREATE=off`, `READ_ONLY=on`.
- Medición propia del tamaño real de la base (`pg_database_size`), comparada con `storage_usage`. La
  plataforma no avisa antes de pausar, y una pausa por almacenamiento no se puede reanudar (Fase 0, §0.7).
- Pipeline 6 (abuso).

**Hecho cuando**
- [ ] El pipeline 6 pasa: payload de más → 422, exceso de creaciones → 429, presupuesto agotado → 503 con `Retry-After`.
- [ ] Una creación anónima sin PoW o con un PoW vencido (más de 2 min) se rechaza.
- [ ] Llenar el presupuesto anónimo en local devuelve 503, y el backend sigue respondiendo reveals.
- [ ] Con `ANON_CREATE=off` la creación anónima se rechaza; con `READ_ONLY=on` se rechaza toda creación.
- [ ] Los pipelines de las Fases 1 y 3 siguen en verde.

## Fase 6 — Primer despliegue: MVP anónimo en producción

**Objetivo:** el producto anónimo funcionando en la nube, dentro de Basic, con la purga diaria.

**Tareas**
- Cuenta de AWS con Paid plan y alerta de presupuesto de USD 1 (los hace el dueño).
- Deploy a `preview`, después a `production`. Deploys solo al mergear a `main`.
- `POST /api/internal/purge` con un token que solo sirve para eso. Cron diario en GitHub Actions,
  más el `backend resume` con un rol OIDC limitado si la Fase 0 dijo que hace falta.
- Workflow manual: 20 reveals concurrentes contra `preview`.
- Páginas de términos y el botón "Reportar" (solo envía el ID).
- Retención corta de CloudWatch Logs.
- Pendientes de la Fase 0 que solo se ven en la nube (`phase0-findings.md`, "Estado de la Fase 0"):
  header de la IP real, vCPU por build, subdominio, instancias de la función, envío de mails sin SMTP
  propio, y si un request diario mueve "Last used".

**Hecho cuando**
- [ ] La URL de producción sirve el flujo completo de crear y revelar.
- [ ] Compartir un link por WhatsApp, Slack y Telegram no consume el secreto (el estado sigue en 1 lectura después de la preview).
- [ ] La prueba manual de 20 reveals contra `preview` da un 200 y 19 410.
- [ ] El cron corrió al menos una vez y borró los vencidos (`{ deleted }` > 0 con un secreto vencido sembrado).
- [ ] El uso del mes en la consola de Amplify está por debajo del 10 % de cada cupo de Basic y el costo en AWS es $0.

## Fase 7 — Cuentas, panel y API keys

**Objetivo:** el modo autenticado completo de las §4.1 y §4.4.

**Tareas**
- Better Auth: registro y login (mail o GitHub, según la Fase 0).
- Creación autenticada con los límites de autenticado (50 lecturas, 7 días, 32 KB).
- `GET /api/me/secrets`, `POST /api/secrets/burn` (quemar), RLS para que cada uno vea solo su metadata.
- API keys: crear (se muestra una vez), listar por prefijo, revocar; `validate_api_key` en SQL con SHA-256.
- Panel en la UI, en los dos idiomas.
- Pipelines 3 (RLS) y 4 (API keys), con usuarios de email aleatorio por corrida.

**Hecho cuando**
- [ ] Los pipelines 3 y 4 pasan en local y en el CI.
- [ ] B no ve ni quema lo de A (403/404), y A no obtiene `ciphertext` ni `iv` por ninguna vía de la Data API.
- [ ] Una API key revocada da 401, y `last_used_at` se actualiza con cada uso.
- [ ] La base guarda solo el hash de la key, nunca la key completa.
- [ ] Desplegado en producción con un deploy manual.

## Fase 8 — Cierre de v1

**Objetivo:** cumplir todos los criterios de aceptación de la §10.

**Tareas**
- Sección del README sobre cómo auditar en DevTools que nada sensible sale del navegador.
- Repasar `docs/ultraman-findings.md`: cada hallazgo con su workaround y, si corresponde, el ticket abierto en Ultraman.
- Revisar la tabla de trazabilidad de abajo, criterio por criterio.

**Hecho cuando**
- [ ] Todos los criterios de la §10 están marcados en la tabla de abajo, con la evidencia enlazada.

---

## Trazabilidad con los criterios de aceptación (§10)

| Criterio de la §10 | Lo cierra |
|---|---|
| Levanta con `aws amplifygen3 local run` y despliega sin errores en Basic | 1 (local), 6 (despliegue) |
| En DevTools, ni el texto plano ni la clave salen en ninguna request | 4 |
| Tests unitarios del módulo de cifrado | 4 |
| Compartir el link en apps de mensajería no consume el secreto | 6 |
| Todos los pipelines de Ultraman en verde, local y en GitHub Actions | 3, 5, 7 |
| Spike local: exactamente un 200, resto 410, cero 5xx | 3 |
| Llenar el presupuesto anónimo devuelve 503 sin pausar el backend | 5 |
| `docs/ultraman-findings.md` con los hallazgos | 0 (se crea), cada fase (se actualiza), 8 (se revisa) |
