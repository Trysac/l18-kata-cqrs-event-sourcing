# devlog — how this repository was built

Schema `devlog.v1` (portfolio protocol §4). One JSON object per line, ISO 8601 timestamps with
offset `-05:00`. Numbers are measured; anything estimated carries `"estimated": true` and the
method.

| File | Content | Written by |
|---|---|---|
| `sessions.jsonl` | one line per work session (tokens from `ccusage`, cost is API-equivalent) | the agent at session close |
| `errors.jsonl` | one line per failure that cost time (build, test, spec, env, review finding) | the agent, in the fix commit |
| `phases.jsonl` | one line per closed phase F0-F6 | the agent at phase close |
| `ci.jsonl` | one line per local validation (`make ci`, `make conformance`, `make e2e`, `make eval`, load) | the `Makefile` (`scripts/ci-log.mjs`) |
| `journal.md` | short daily diary: done, failed, learned, decisions (links ADRs) | the agent |

Regenerate the report: `make report` → `docs/development-report.md` (+ SVG charts in
`docs/img/`). The script is `scripts/devlog-report.ts`; it reads only these files and git.
