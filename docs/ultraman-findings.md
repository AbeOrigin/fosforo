# Hallazgos sobre Ultraman

Lo que Fósforo quiso probar con Ultraman y no pudo, o pudo solo con un rodeo. Cada hallazgo tiene qué
se quería probar, qué faltó y el workaround que se usó. Versiones probadas: **1.11.0**, y repetido
con **1.12.0** el 19/12/2026, con el mismo resultado (CLI de la app de escritorio).

| # | Área | Resumen | Estado |
|---|---|---|---|
| U1 | Checks | No hay assert de status contra un conjunto (200 **o** 410) | abierto |
| U2 | Load | No hay thresholds por código de status: no se puede exigir "exactamente un 2xx, cero 5xx" | abierto |
| U3 | Load | El reporte agrupa los códigos por clase (2xx, 4xx), no por código exacto | abierto |
| U4 | Load | Una etapa `rate` arranca en rampa desde 0 y la doc no lo dice | abierto |
| U5 | Load | El veredicto dice "sin errores" con 95 `requestErrors` | abierto |
| U6 | Instalación | El CLI que queda en el PATH no se actualiza con la app | abierto |
| U7 | Load | Un assert que falla en el bloque `after` no hace fallar la corrida | abierto |
| U8 | Load | En `after.with`, `{{secret_id}}` (export del `before`) llega vacío | abierto |

Repro autónomo de U1, U2, U5, U7 y U8 (servidor Node sin dependencias, sin Amplify):
[`ultraman-repro/spike-after/`](ultraman-repro/spike-after/README.md).

---

### U1 — Assert de status contra un conjunto

- **Qué se quería probar:** en el spike, cada reveal tiene que dar 200 o 410, y cualquier otra cosa
  (sobre todo un 5xx) tiene que hacer fallar la iteración.
- **Qué faltó:** `assert: status` solo acepta `equals:` con un valor. No hay `in: [200, 410]`, ni
  `lessThan` sobre el status.
- **Workaround:** el paso de reveal va sin assert de status. Así un 5xx **no** falla la iteración, y el
  spike con 5xx terminaría en verde (ver U2).

### U2 — Thresholds por código de status

- **Qué se quería probar:** la invariante del spec (§4.3): 100 reveals simultáneos sobre un secreto de
  1 lectura dan exactamente un 200, el resto 410 y cero 5xx, y la corrida falla si no.
- **Qué faltó:** los thresholds son `p50/p95/p99/max`, `errors`, `failedIterations`, `minRps`, `apdex`,
  `maxWait`, `streamErrors` y `steps`. Ninguno mira los códigos. El reporte sí los trae por paso
  (`steps[].codes`, por ejemplo `{"2xx":1,"4xx":95,"5xx":0}`), pero no se pueden usar para pasar o fallar.
- **Workaround:** leer el reporte de `--json` en el CI y fallar con un script de una línea, o contar en
  la tabla `reveal_audit` (`count = 1`), como prevé el spec.
- **Propuesta:** `thresholds: { steps: { reveal: { codes: { 2xx: { equals: 1 }, 5xx: 0 } } } }`.

### U3 — Códigos por clase y no exactos

- **Qué se quería probar:** distinguir en el spike un 410 (ya consumido) de un 429 (rate limit), que
  significan cosas opuestas para la prueba.
- **Qué faltó:** `codes` agrupa en `2xx/3xx/4xx/5xx/error`. Un 429 se cuenta como un 410.
- **Workaround:** en `TEST_MODE`, apagar el rate limit de consumo (decisión D2 del plan), para que el
  único 4xx posible sea el 410.

### U4 — La etapa `rate` arranca en rampa

- **Qué se quería probar:** 100 llegadas en 1 segundo.
- **Qué pasó:**
  - `stages: [{ rate: 100, for: 1s }]` dio **53** iteraciones. La etapa sube desde 0, igual que una de `users`.
  - Con `[{ rate: 100, for: 0s }, { rate: 100, for: 1s }]` dio 96 o 97, todavía no 100.
  - La referencia dice "rate: N iterations per second" y no aclara que hay rampa.
- **Workaround:** una etapa de `0s` para saltar a la tasa. El conteo exacto no importa para la invariante,
  porque se mide "un 2xx" sobre las N que salieron.
- **Propuesta:** documentar la rampa, o tener una forma de mandar "exactamente N, todas juntas"
  (`iterations: 100, at: once`).

### U5 — "Sin errores" con 95 `requestErrors`

- **Qué pasó:** el reporte del spike trae `requestErrors: 95` y `failedIterations: 0`, y el veredicto dice
  "…without errors". Los 4xx cuentan como errores de request pero no como errores del veredicto.
- **Por qué importa:** quien lee solo el veredicto no se entera de que hubo 95 respuestas 4xx. Acá eso era
  lo esperado, pero en otra prueba podría ser el problema.
- **Propuesta:** que el veredicto mencione los 4xx y 5xx aunque no hayan fallado iteraciones, o un
  threshold `requestErrors`.

### U6 — El CLI del PATH se queda viejo

- **Qué pasó:**
  - `ultraman` en el PATH es `%LOCALAPPDATA%\ultraman-cli\ultraman.cmd`, versión **1.1.1** (del 15/11).
  - La app de escritorio está en **1.11.0** y trae su propio CLI: `node %LOCALAPPDATA%\Ultraman\bin\ultraman.js`.
  - En "Agregar o quitar programas" la app figura como 1.6.0.
  - Después de actualizar la app a 1.12.0, el CLI del PATH sigue en 1.1.1 y "Agregar o quitar
    programas" sigue diciendo 1.6.0.
- **Por qué importa:** los pipelines locales corrían con una versión vieja sin que nadie se diera cuenta.
- **Workaround:** llamar al `bin/ultraman.js` de la app.
- **Propuesta:** que el updater actualice o reemplace el CLI del PATH, o que avise si hay uno viejo, y
  que actualice el `DisplayVersion`.

### U7 — Un assert que falla en el `after` no hace fallar la corrida

- **Qué se quería probar:** sacarle a Ultraman la cuenta de los códigos (U1 a U3) y que la haga el
  servidor. Cada reveal exitoso se anota en una tabla de auditoría (el `reveal_audit` del spec), y un bloque
  `after` del load test pregunta cuántos hubo y exige `reveals == 1` y que la fila no exista.
- **Qué pasó:**
  - El `after` corre, consulta y evalúa bien: con la cuenta correcta pasa.
  - Con `expected: 2` el assert falla ("expected 2, got 1") y aparece en `steps[]` del reporte
    `--json` con `failed: 1`.
  - Pero **el código de salida es 0**, el veredicto es `holds` y el JUnit dice `failures="0"`. En el CI la
    prueba saldría en verde.
- **Workaround:** el mismo script de una línea de U2, que lee del `--json` los pasos con `failed > 0`.
  O, sin el `after`: crear el secreto aparte, pasarle el id al load con `--input secret_id=…`, y verificar
  con un pipeline común (`ultraman run verify --input secret_id=…`), cuyos asserts sí cambian el código de salida.
- **Propuesta:** que un assert fallido en `before` o `after` falle la corrida (exit 1) y salga en el JUnit.

### U8 — `{{secret_id}}` vacío en `after.with`

- **Qué pasó:**
  - Con `after: { block: verify, with: { secret_id: "{{secret_id}}", expected: 1 } }`, el bloque recibió un
    id vacío y contó 0 reveals.
  - Sin pasarlo (`with: { expected: 1 }`), el `after` recibe solo el `secret_id` que exportó el `before`, y anda.
- **Por qué importa:** lo natural es escribirlo explícito, y así falla sin avisar: el template se resuelve
  a vacío en vez de dar error. Sumado a U7, la verificación queda rota y en verde.
- **Workaround:** no pasar en `with` los exports del `before`, porque llegan solos.
- **Propuesta:** resolver `{{…}}` en `after.with` con los exports del `before`, o dar error cuando un
  template de `with` no tiene valor.

---

## Lo que funcionó bien

- Un bloque `before` exporta `secret_id`, y el escenario lo usa como input. El seed por test anda.
- El reporte por paso con `codes` deja ver la invariante del spike aunque no se pueda exigir (U2).
- Que la publishable key vaya en el env es válido: no es un secreto.
