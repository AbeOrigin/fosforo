# U9 — `run-action` cannot run more than one pipeline

Found on 2026-12-20 in the Fósforo CI (AbeOrigin/fosforo, PR 2).

- **Action:** `ultraman-app/run-action@v1`, commit `0da5883` from 2026-11-08.
- **Pinned CLI:** `version: 1.12.0`.
- **Runner:** `ubuntu-latest`, which was Ubuntu 26.04.

## Summary

The `pipelines` input says "Pipelines to run, one per line (names or ids)", and `run.sh` follows that.
It appends every line as another positional argument to a **single** `ultraman run`. CLI 1.12.0 accepts
exactly one pipeline, so any value with two or more pipelines fails with exit 2 before running anything.

The documentation and the action agree with each other. It is the action and the CLI that disagree, so
fixing the docs would not fix it.

## Reproduce

### In GitHub Actions

```yaml
- uses: ultraman-app/run-action@v1
  with:
    pipelines: |
      smoke
      secret-flow
    env: local
    version: 1.12.0
```

Log of the `run.sh` step:

```
INPUT_PIPELINES: smoke
secret-flow
give exactly one of: a pipeline, --all, --tag X or --collection ID
usage: ultraman run (<pipeline> | --all | --tag X... | --collection ID) ...
##[error]Process completed with exit code 2.
```

A comma-separated value (`pipelines: smoke,secret-flow`) also fails. It is taken as one name:

```
the pipeline `smoke,secret-flow` doesn't exist. Available: secret-flow, smoke
##[error]Process completed with exit code 2.
```

### Without GitHub (the exact command `run.sh` builds)

In any project with two pipelines:

```bash
ultraman --version          # ultraman 1.12.0
ultraman run --local smoke secret-flow --env local --yes
echo $?                     # 2
```

Output: `give exactly one of: a pipeline, --all, --tag X or --collection ID`.

## Where it breaks

`run.sh` in run-action:

```bash
args=(run --local)
...
  while IFS= read -r line; do
    line=$(trim "$line")
    [ -n "$line" ] && args+=("$line")     # every line becomes one more positional argument
  done <<< "$INPUT_PIPELINES"
...
run_cli "${args[@]}"                      # a single `ultraman run` with N pipelines
```

## Expected

With N lines in `pipelines`, all N pipelines run, with one JUnit report and one exit code for the step:
0 if all of them pass, 1 if any fails, 2 if one could not run.

## Proposals (any one fixes it)

1. **CLI:** `ultraman run a b c` accepts several pipelines and treats them like `--all` restricted to those
   names. This keeps the action as it is.
2. **Action:** run one `ultraman run` per line, merge the JUnit reports and return the worst exit code.
3. **Both, as a minimum:** accept commas as well as line breaks, since that is the first thing people try.
   If several pipelines are not supported for a version, the action should fail with a clear message
   ("this CLI version runs one pipeline per call; use args: --all or --tag") instead of exit 2 with the
   CLI usage text.

## Workaround in use

```yaml
- uses: ultraman-app/run-action@v1
  with:
    args: --all
    env: local
    version: 1.12.0
```

This runs every pipeline in the project. To run only some of them you can use `--tag`, but that means
tagging the pipelines just to get around the bug.

## Not verified

Whether a CLI newer than 1.12.0 accepts several pipelines. If it does, the bug is still there, because
the action lets you pin a version it does not work with and gives no warning.
