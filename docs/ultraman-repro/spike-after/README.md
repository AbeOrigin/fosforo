# Repro para Ultraman: un spike roto que sale en verde

Caso real de Fósforo (bóveda de secretos de una sola lectura), reducido a un servidor Node sin
dependencias. Probado con **Ultraman 1.12.0** el 19/12/2026.

## Qué hay que poder probar

100 requests casi simultáneos intentan revelar el mismo secreto de **una sola lectura**. Lo correcto:

- exactamente **un** `200` (el que lo ve),
- el resto `410 Gone`,
- **cero** `5xx`.

Si eso no se cumple, `ultraman run --load` tiene que salir con **exit 1** y el JUnit tiene que tener una falla.
Hoy no hay forma de lograrlo.

## Cómo correrlo

```powershell
node server.mjs            # en una terminal: servidor correcto
node server.mjs --broken   # o este: entrega el secreto dos veces y devuelve un 500
```

```powershell
ultraman run --load spike-pass --env local --junit junit.xml
```

| Archivo | Qué hace |
|---|---|
| `server.mjs` | `POST /secrets` crea un secreto y devuelve `{id}`. `POST /secrets/:id/reveal` devuelve 200 la primera vez y 410 las siguientes. `GET /audit/:id` devuelve `{reveals, row_exists}`: el servidor cuenta los reveals exitosos |
| `blocks/seed.yaml` | `before`: crea el secreto y exporta `secret_id` |
| `pipelines/reveal-once.yaml` | El escenario: un reveal, **sin assert de status** (ver bug 1) |
| `blocks/verify.yaml` | `after`: pide `/audit/:id` y exige `reveals == expected` y `row_exists == false` |
| `load-tests/spike-pass.yaml` | `after` con `expected: 1` |
| `load-tests/spike-fails.yaml` | `after` con `expected: 2`, para forzar que el assert del `after` falle |
| `load-tests/spike-template.yaml` | `after` con `secret_id: "{{secret_id}}"` explícito |

## Resultados

| Servidor | Load test | Códigos del reveal | Assert del `after` | Exit | Veredicto | JUnit |
|---|---|---|---|---|---|---|
| correcto | `spike-pass` | 2xx 1 · 4xx 96 · 5xx 0 | pasa | 0 | holds | 0 fallas ✅ |
| correcto | `spike-fails` | 2xx 1 · 4xx 96 · 5xx 0 | **falla**: "expected 2, got 1" | **0** | holds | **0 fallas** ❌ |
| correcto | `spike-template` | 2xx 1 · 4xx 96 · 5xx 0 | **falla**: "expected 200, got 400" (id vacío) | **0** | holds | **0 fallas** ❌ |
| **`--broken`** | `spike-pass` | **2xx 2** · 4xx 95 · **5xx 1** | **falla**: "expected 1, got 2" | **0** | **holds**, "without errors" | **0 fallas** ❌ |

La última fila es el problema completo. El servidor entregó un secreto de una sola lectura **dos veces**
y además tiró un 500. Ultraman lo midió y lo muestra en el reporte, pero la corrida sale en verde.

## Los bugs, en orden de impacto

### 1. Un assert que falla en `after` (o en `before`) no hace fallar la corrida (U7)

- **Esperado:** `failed > 0` en un paso del `after` → exit 1, testcase con `<failure>` en el JUnit, y que el
  veredicto lo mencione.
- **Hoy:** el fallo aparece en `report.steps[]` del `--json` (`path[0] === -3`, `failed: 1`, con el mensaje),
  y nada más.
- **Por qué importa acá:** es la forma natural de verificar la invariante desde el servidor (un conteo en
  una tabla de auditoría). Sin esto, el control existe pero no puede fallar.

### 2. No hay thresholds por código de status (U2)

- **Esperado:** poder escribir algo así:
  ```yaml
  thresholds:
    steps:
      reveal:
        codes: { 2xx: { equals: 1 }, 5xx: 0 }
  ```
- **Hoy:** los datos ya están en el reporte (`steps[].codes`), pero los thresholds solo aceptan
  `p50/p95/p99/max`, `errors`, `failedIterations`, `minRps`, `apdex`, `maxWait`, `streamErrors` y `steps`
  (con latencias y `errors`).

### 3. No hay assert de status contra un conjunto (U1)

- **Esperado:** `assert: status` con `in: [200, 410]`. Así un 500 falla la iteración, y `failedIterations: 0`
  lo atrapa sin necesidad del punto 2.
- **Hoy:** solo `equals:` con un valor. Si pongo `equals: 200`, los 410 correctos fallan. Si no pongo nada,
  pasa el 500 (fila `--broken`).

### 4. `{{secret_id}}` en `after.with` llega vacío (U8)

- **Esperado:** `with: { secret_id: "{{secret_id}}" }` resuelve al valor que exportó el `before`, o da un
  error claro si no hay valor.
- **Hoy:** se resuelve a `""` sin avisar. El `after` pide `/audit/` y el servidor contesta 400 (fila
  `spike-template`). Si no se pasa nada en `with`, el export del `before` llega solo y anda.
- Sumado al bug 1, la verificación queda rota y además en verde.

## Menores (mismo caso)

- **El veredicto dice "without errors"** con 95 respuestas 4xx y un 5xx (U5). Las respuestas que no hacen
  fallar la iteración no aparecen en el texto.
- **Los códigos se agrupan por clase** (U3): un `429` (rate limit) se cuenta igual que un `410`. En este caso
  significan cosas opuestas.
- **`rate: 100, for: 1s` manda unas 53 iteraciones**, porque sube desde 0, y la referencia no lo dice (U4). Con
  una etapa previa `{ rate: 100, for: 0s }` salen 96 a 98.
- **El `ultraman` del PATH es un CLI viejo** (`%LOCALAPPDATA%\ultraman-cli`, 1.1.1). No se actualiza con la app
  (1.12.0), y "Agregar o quitar programas" dice 1.6.0 (U6). Estos resultados salen de
  `node %LOCALAPPDATA%\Ultraman\bin\ultraman.js`.

## Con cualquiera de estos arreglos alcanza

Cualquiera de los bugs **1**, **2** o **3** arreglado ya hace que la fila `--broken` salga con exit 1.
El 1 es el más general: sirve para cualquier invariante que solo el servidor puede contar.
