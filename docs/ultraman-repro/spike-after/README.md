# Ultraman repro: a broken spike that exits green

A real Fósforo case (single-read secret vault), reduced to a dependency-free Node server. Tested with
**Ultraman 1.12.0** on 2026-12-19.

## What needs to be testable

100 nearly simultaneous requests try to reveal the same **single-read** secret. The correct outcome:

- exactly **one** `200` (the one that sees it),
- the rest `410 Gone`,
- **zero** `5xx`.

If that doesn't hold, `ultraman run --load` must exit with **exit 1** and the JUnit report must contain a failure.
Today there is no way to achieve that.

## How to run it

```powershell
node server.mjs            # in one terminal: correct server
node server.mjs --broken   # or this one: delivers the secret twice and returns a 500
```

```powershell
ultraman run --load spike-pass --env local --junit junit.xml
```

| File | What it does |
|---|---|
| `server.mjs` | `POST /secrets` creates a secret and returns `{id}`. `POST /secrets/:id/reveal` returns 200 the first time and 410 afterwards. `GET /audit/:id` returns `{reveals, row_exists}`: the server counts successful reveals |
| `blocks/seed.yaml` | `before`: creates the secret and exports `secret_id` |
| `pipelines/reveal-once.yaml` | The scenario: one reveal, **with no status assert** (see bug 1) |
| `blocks/verify.yaml` | `after`: requests `/audit/:id` and requires `reveals == expected` and `row_exists == false` |
| `load-tests/spike-pass.yaml` | `after` with `expected: 1` |
| `load-tests/spike-fails.yaml` | `after` with `expected: 2`, to force the `after` assert to fail |
| `load-tests/spike-template.yaml` | `after` with an explicit `secret_id: "{{secret_id}}"` |

## Results

| Server | Load test | Reveal codes | `after` assert | Exit | Verdict | JUnit |
|---|---|---|---|---|---|---|
| correct | `spike-pass` | 2xx 1 · 4xx 96 · 5xx 0 | passes | 0 | holds | 0 failures ✅ |
| correct | `spike-fails` | 2xx 1 · 4xx 96 · 5xx 0 | **fails**: "expected 2, got 1" | **0** | holds | **0 failures** ❌ |
| correct | `spike-template` | 2xx 1 · 4xx 96 · 5xx 0 | **fails**: "expected 200, got 400" (empty id) | **0** | holds | **0 failures** ❌ |
| **`--broken`** | `spike-pass` | **2xx 2** · 4xx 95 · **5xx 1** | **fails**: "expected 1, got 2" | **0** | **holds**, "without errors" | **0 failures** ❌ |

The last row is the whole problem. The server handed out a single-read secret **twice** and also threw a 500.
Ultraman measured it and shows it in the report, but the run exits green.

## The bugs, in order of impact

### 1. A failing assert in `after` (or `before`) does not fail the run (U7)

- **Expected:** `failed > 0` in an `after` step → exit 1, a testcase with `<failure>` in the JUnit report, and the
  verdict mentioning it.
- **Today:** the failure shows up in `report.steps[]` of the `--json` output (`path[0] === -3`, `failed: 1`, with the message),
  and nowhere else.
- **Why it matters here:** it is the natural way to verify the invariant from the server (a count in an audit
  table). Without this, the check exists but cannot fail.

### 2. No thresholds on status codes (U2)

- **Expected:** being able to write something like:
  ```yaml
  thresholds:
    steps:
      reveal:
        codes: { 2xx: { equals: 1 }, 5xx: 0 }
  ```
- **Today:** the data is already in the report (`steps[].codes`), but thresholds only accept
  `p50/p95/p99/max`, `errors`, `failedIterations`, `minRps`, `apdex`, `maxWait`, `streamErrors` and `steps`
  (with latencies and `errors`).

### 3. No status assert against a set (U1)

- **Expected:** `assert: status` with `in: [200, 410]`. That way a 500 fails the iteration, and `failedIterations: 0`
  catches it without needing point 2.
- **Today:** only `equals:` with a single value. With `equals: 200`, the correct 410s fail. With nothing,
  the 500 passes (the `--broken` row).

### 4. `{{secret_id}}` in `after.with` arrives empty (U8)

- **Expected:** `with: { secret_id: "{{secret_id}}" }` resolves to the value exported by `before`, or gives a
  clear error if there is no value.
- **Today:** it resolves to `""` without warning. The `after` requests `/audit/` and the server answers 400 (the
  `spike-template` row). If nothing is passed in `with`, the `before` export arrives on its own and works.
- Combined with bug 1, the verification ends up broken and green.

## Minor (same case)

- **The verdict says "without errors"** with 95 4xx responses and one 5xx (U5). Responses that don't fail
  the iteration don't appear in the text.
- **Codes are grouped by class** (U3): a `429` (rate limit) counts the same as a `410`. In this case they
  mean opposite things.
- **`rate: 100, for: 1s` sends about 53 iterations**, because it ramps up from 0, and the reference doesn't say so (U4). With
  a previous `{ rate: 100, for: 0s }` stage you get 96 to 98.
- **The `ultraman` on the PATH is an old CLI** (`%LOCALAPPDATA%\ultraman-cli`, 1.1.1). It doesn't update with the app
  (1.12.0), and "Add or remove programs" says 1.6.0 (U6). These results come from
  `node %LOCALAPPDATA%\Ultraman\bin\ultraman.js`.

## Fixing any one of these is enough

Fixing any of bugs **1**, **2** or **3** already makes the `--broken` row exit 1.
Bug 1 is the most general: it works for any invariant that only the server can count.
