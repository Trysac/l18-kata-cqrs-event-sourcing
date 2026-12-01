# Load profiles (k6)

| Profile | File | Shape | Use |
|---|---|---|---|
| `judging-rush` | `k6/judging-rush.js` | constant 200 VU for 5 min; 70 % `PUT ratings/me`, 30 % `GET leaderboard` on `tiny-worlds-2027` | comparison runs of every backend kata (5 runs, median) |
| smoke | same file, `VUS=5 DURATION=20s` | — | `make load-smoke` checks the harness against the reference oracle |

Preconditions: the kata is in test mode with the seed loaded (`seed/README.md`) and the clock at
`2027-03-20T12:00:00Z`, so `tiny-worlds-2027` is in judging. `setup()` creates 200 load-only
community raters (`load-rater-0001`…), so every vote is valid and repeated votes are replacements
(200) after the first (201).

Output: `handleSummary` writes a `katajam-load-result.v1` JSON (requests, rps, p50/p95/p99/max,
error rate, votes, reads) whose fields feed the `execution` group of `kata-metrics.v1`.

k6 is pinned to **v2.3.0** (`scripts/lib/tools.ts`, SHA-256 from the release checksums); on
Windows `make load-smoke` downloads it into `.tools/k6/`, elsewhere set `K6_BIN`.

Full-size runs are not executed on the shared development PC (protocol §3.0: no heavy
long-running processes); they run in each kata's comparison job.
