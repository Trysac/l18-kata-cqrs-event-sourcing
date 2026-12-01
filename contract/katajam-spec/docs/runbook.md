# Runbook

## Start-up

| Goal | Command | Expected |
|---|---|---|
| Install | `make setup` | `hurl: …/.tools/hurl/hurl.exe (hurl 8.1.0 …)`, hook installed |
| Health of the toolchain | `make doctor` | `0 missing`; pending lines name what waits on Miguel |
| Full gate | `make ci` | `make ci: OK`, one new line in `devlog/ci.jsonl` |
| Oracle for manual tests | `make oracle` | listening on 127.0.0.1:29200 in test mode; Ctrl+C stops it |
| Site | `make site && make site-serve` | 16 pages on 127.0.0.1:29210 |

## Known failures

| Symptom | Cause | Fix |
|---|---|---|
| `could not run hurl` | `.tools/hurl` missing | `make setup`, or set `HURL_BIN` |
| Hurl "Exec format error" on Windows | npm Hurl package (truncated binary, E001) | do not use it; `make setup` installs the pinned archive |
| `checksum mismatch for hurl-…zip` | tampered or changed download | stop; verify the release on GitHub before updating the pinned hash |
| Conformance hangs with no output | a blocking child process in the same process as the oracle (E003) | spawn children asynchronously |
| `EADDRINUSE 29200` | another oracle running | stop it (Ctrl+C in its terminal); never kill `node` by image name — other sessions run Node too |
| `expected 46 base scenarios` | a file added or removed in `conformance/hurl/` | the count is part of the contract: change it with a spec minor version |
| `seed snapshot differs` | generator or faker changed | `make seed`, review the diff, bump the seed version if bytes change |
| Suite mutation: `SURVIVED <fault>` | a scenario lost the assertion that caught it | restore or add the assertion; never delete the fault |
| devlog line rejected by `make ci` | a JSONL line written through the shell lost a backslash (E010) | edit with an editor; keep one JSON object per line |

## Rollback

Releases are tags (`spec-vX.Y.Z`); katas pin a tag, so a bad release is withdrawn by publishing
a fixed patch release and asking katas to move. Never move or delete a published tag.

## Credential leak

The repository holds no secrets. If gitleaks flags a real secret: rotate it at its provider
first, then remove it from history with a new commit and record the incident in
`devlog/errors.jsonl` (category `security`).
