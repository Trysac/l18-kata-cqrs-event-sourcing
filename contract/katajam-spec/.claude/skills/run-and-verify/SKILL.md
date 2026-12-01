---
name: run-and-verify
description: Starts the shared portfolio platform and the project, seeds synthetic data, runs the scripted demo, checks container and endpoint health, then reads the telemetry back (the project's trace in Tempo, the virtual key's spend in the LLM gateway) and reports PASS or FAIL per check. Use when asked to run, start, boot, smoke-test or demo the project, to confirm that a change works end to end, or before a release, a recording or a review.
license: Apache-2.0
metadata:
  author: portfolio-platform
  version: "1.0.0"
---

# Run and verify

## Activation Contract

Load when the user wants the project running and proven healthy: "run it", "make up and check",
"does the demo work", "smoke test", "verify the traces/spend", "is it ready to demo". Not for
unit tests only (`make test`) or for evals (use `run-evals-and-update-baseline`).

## Hard Rules

- Never read, print or write `.env` or any key. If `.env` is missing, ask the human to run
  `cp .env.example .env` and set `LLM_GATEWAY_KEY` to the project's `dev` virtual key.
- Traffic goes through the gateway only; the demo must run on `mock/echo` or cached answers.
- Ports stay on `127.0.0.1`; never run `make expose` unless the human asks for it.
- A check is PASS only when the script observed it. Never infer PASS from a command's exit code alone.
- Validate-fix-repeat: at most 3 fix iterations per failing check, then report FAIL with evidence.

## Decision Gates

| Situation | Action |
|---|---|
| network `portfolio-platform-observability_default` missing | `make platform-up` (needs `PORTFOLIO_PLATFORM_DIR`, default `../portfolio-platform`) |
| platform already up | skip `platform-up`; optionally `make -C "$PORTFOLIO_PLATFORM_DIR" smoke` |
| no HTTP health endpoint yet | omit `--health`; container health still counts |
| check FAILS | read [references/troubleshooting.md](references/troubleshooting.md), fix, re-run only that step |

## Execution Steps

1. `make platform-up` (skip when the network exists), then `make up` (waits for `healthy`).
2. `make seed`.
3. Snapshot spend before the demo:
   `python3 .claude/skills/run-and-verify/scripts/verify_run.py --snapshot evidence/local/spend-before.json`
4. `make demo`.
5. Verify (add one `--health URL` per app endpoint, for example `http://127.0.0.1:8000/health`):
   `python3 .claude/skills/run-and-verify/scripts/verify_run.py --spend-baseline evidence/local/spend-before.json --health <url>`
   It checks the platform network, every compose service `healthy`, each health URL (2xx), at
   least one trace with `project.id=<slug>` in Tempo during the window, and the key's spend
   (`/key/info`; the delta against the snapshot). It writes `evidence/local/run-verify.json`.
6. On FAIL: fix, re-run the failing step and step 5 (validate-fix-repeat, at most 3 times).

## Output Contract

Return a table `check | PASS/FAIL | observed detail` copied from the script output, the report
path, the total wall time of `make up`, and for each FAIL the fix attempted and what remains.
Never paste key values.

## References

- [references/troubleshooting.md](references/troubleshooting.md): known failures and fixes.
- `docs/runbooks/README.md` of the project: start-up, known failures, rollback.
- `scripts/verify_run.py --help`: options (URLs default to the platform's loopback ports).
