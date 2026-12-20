# Ultraman findings

What Fósforo tried to test with Ultraman and couldn't, or could only with a workaround. Each finding has what
we wanted to test, what was missing and the workaround used. Versions tested: **1.11.0**, repeated
with **1.12.0** on 2026-12-19 with the same result (desktop app CLI).

| # | Area | Summary | Status |
|---|---|---|---|
| U1 | Checks | No status assert against a set (200 **or** 410) | open |
| U2 | Load | No thresholds per status code: you can't require "exactly one 2xx, zero 5xx" | open |
| U3 | Load | The report groups codes by class (2xx, 4xx), not by exact code | open |
| U4 | Load | A `rate` stage ramps up from 0 and the docs don't say so | open |
| U5 | Load | The verdict says "without errors" with 95 `requestErrors` | open |
| U6 | Installation | The CLI left on the PATH is not updated with the app | open |
| U7 | Load | A failing assert in the `after` block does not fail the run | open |
| U8 | Load | In `after.with`, `{{secret_id}}` (an export of `before`) arrives empty | open |
| U9 | GitHub Action | `run-action` documents "one pipeline per line" but passes them all to one `ultraman run`, which accepts only one | open |

Standalone repro of U1, U2, U5, U7 and U8 (dependency-free Node server, no Amplify):
[`ultraman-repro/spike-after/`](ultraman-repro/spike-after/README.md).

---

### U1 — Status assert against a set

- **What we wanted to test:** in the spike, every reveal must return 200 or 410, and anything else
  (especially a 5xx) must fail the iteration.
- **What was missing:** `assert: status` only accepts `equals:` with a single value. There is no `in: [200, 410]`, nor
  `lessThan` on the status.
- **Workaround:** the reveal step has no status assert. This way a 5xx does **not** fail the iteration, and the
  spike with 5xx would end green (see U2).

### U2 — Thresholds per status code

- **What we wanted to test:** the spec invariant (§4.3): 100 simultaneous reveals on a 1-read secret give exactly
  one 200, the rest 410 and zero 5xx, and the run fails otherwise.
- **What was missing:** the thresholds are `p50/p95/p99/max`, `errors`, `failedIterations`, `minRps`, `apdex`,
  `maxWait`, `streamErrors` and `steps`. None of them looks at codes. The report does include them per step
  (`steps[].codes`, for example `{"2xx":1,"4xx":95,"5xx":0}`), but they can't be used to pass or fail.
- **Workaround:** read the `--json` report in CI and fail with a one-line script, or count in the
  `reveal_audit` table (`count = 1`), as the spec foresees.
- **Proposal:** `thresholds: { steps: { reveal: { codes: { 2xx: { equals: 1 }, 5xx: 0 } } } }`.

### U3 — Codes by class, not exact

- **What we wanted to test:** tell apart, in the spike, a 410 (already consumed) from a 429 (rate limit), which
  mean opposite things for the test.
- **What was missing:** `codes` groups into `2xx/3xx/4xx/5xx/error`. A 429 is counted as a 410.
- **Workaround:** in `TEST_MODE`, turn off the consume rate limit (decision D2 of the plan), so the
  only possible 4xx is the 410.

### U4 — The `rate` stage ramps up

- **What we wanted to test:** 100 arrivals in 1 second.
- **What happened:**
  - `stages: [{ rate: 100, for: 1s }]` gave **53** iterations. The stage ramps up from 0, just like a `users` one.
  - With `[{ rate: 100, for: 0s }, { rate: 100, for: 1s }]` it gave 96 or 97, still not 100.
  - The reference says "rate: N iterations per second" and doesn't mention the ramp.
- **Workaround:** a `0s` stage to jump to the rate. The exact count doesn't matter for the invariant,
  because what is measured is "one 2xx" out of the N that went out.
- **Proposal:** document the ramp, or provide a way to send "exactly N, all at once"
  (`iterations: 100, at: once`).

### U5 — "Without errors" with 95 `requestErrors`

- **What happened:** the spike report has `requestErrors: 95` and `failedIterations: 0`, and the verdict says
  "…without errors". 4xx responses count as request errors but not as verdict errors.
- **Why it matters:** someone who reads only the verdict doesn't find out there were 95 4xx responses. Here that was
  expected, but in another test it could be the problem.
- **Proposal:** have the verdict mention 4xx and 5xx even when no iterations failed, or add a
  `requestErrors` threshold.

### U6 — The PATH CLI goes stale

- **What happened:**
  - `ultraman` on the PATH is `%LOCALAPPDATA%\ultraman-cli\ultraman.cmd`, version **1.1.1** (from 15/11).
  - The desktop app is at **1.11.0** and ships its own CLI: `node %LOCALAPPDATA%\Ultraman\bin\ultraman.js`.
  - In "Add or remove programs" the app shows as 1.6.0.
  - After updating the app to 1.12.0, the PATH CLI is still at 1.1.1 and "Add or remove
    programs" still says 1.6.0.
- **Why it matters:** local pipelines were running on an old version without anyone noticing.
- **Workaround:** call the app's `bin/ultraman.js`.
- **Proposal:** have the updater update or replace the PATH CLI, or warn if an old one exists, and
  update the `DisplayVersion`.

### U7 — A failing assert in `after` does not fail the run

- **What we wanted to test:** take the counting of codes away from Ultraman (U1 to U3) and let the server
  do it. Each successful reveal is recorded in an audit table (the spec's `reveal_audit`), and a load test `after`
  block asks how many there were and requires `reveals == 1` and that the row doesn't exist.
- **What happened:**
  - The `after` runs, queries and evaluates fine: with the right count it passes.
  - With `expected: 2` the assert fails ("expected 2, got 1") and appears in `steps[]` of the
    `--json` report with `failed: 1`.
  - But **the exit code is 0**, the verdict is `holds` and the JUnit says `failures="0"`. In CI the
    test would come out green.
- **Workaround:** the same one-line script as U2, which reads from the `--json` the steps with `failed > 0`.
  Or, without the `after`: create the secret separately, pass the id to the load test with `--input secret_id=…`, and verify
  with a regular pipeline (`ultraman run verify --input secret_id=…`), whose asserts do change the exit code.
- **Proposal:** a failed assert in `before` or `after` should fail the run (exit 1) and show up in the JUnit.

### U8 — Empty `{{secret_id}}` in `after.with`

- **What happened:**
  - With `after: { block: verify, with: { secret_id: "{{secret_id}}", expected: 1 } }`, the block received an
    empty id and counted 0 reveals.
  - Without passing it (`with: { expected: 1 }`), the `after` receives only the `secret_id` exported by `before`, and it works.
- **Why it matters:** the natural thing is to write it explicitly, and it then fails silently: the template resolves
  to empty instead of raising an error. Combined with U7, the verification ends up broken and green.
- **Workaround:** don't pass `before` exports in `with`, since they arrive on their own.
- **Proposal:** resolve `{{…}}` in `after.with` with the `before` exports, or raise an error when a
  `with` template has no value.

### U9 — `run-action` with more than one pipeline fails

- **What happened (2026-12-20, Fósforo PR 2):**
  - With `pipelines: smoke,secret-flow`, the run said the pipeline `smoke,secret-flow` does not exist (exit 2).
  - With one per line, as the input's description says, `ultraman run` failed with "give exactly one of: a pipeline, --all, --tag X or --collection ID" (exit 2).
- **Why it matters:** the documented way to run several pipelines in CI does not work, and the only signal is exit 2 in the action log.
- **Workaround:** `args: --all` with no `pipelines` input (or `--tag`).
- **Proposal:** have the action run one `ultraman run` per line and merge the JUnit, or let `ultraman run` take several pipeline names; accept commas as well.

---

## What worked well

- A `before` block exports `secret_id`, and the scenario uses it as input. The per-test seed works.
- The per-step report with `codes` lets you see the spike invariant even though you can't enforce it (U2).
- Putting the publishable key in the env is fine: it isn't a secret.
