# Kata CQRS + event sourcing — state

Last update: 2026-12-26 (verified tokens are cached: container vote p95 101-121 ms against 151-154 ms before, 100 ms target still not met, v1.1.2. Before that, D3 amendment 2: no 5 min slowdown on a quiet host, heap growth per event fixed (E130), container vote p95 126.8 ms. Before that, wave 3 done: vulnerability sweep to 0 Critical / 0 High in both images and the tracked files via Alpine bases, ADR-0025; T17 C1/C2/A10 closed, E128; ADR-0019 accepted; D3 gap broken down, no change kept). Before that, 2026-12-21 (wave 2 done: ADR-0023 and ADR-0024 accepted; final image acceptance 59/59; D3 1 336.9 req/s, vote p95 2.42 s -> 302 ms (host 61-92 ms), lag p95 215 ms; D4 boot 20.2 -> 14.0 s, recorded not gated; E125-E127 fixed)
Phase: F6 + E8 (v1.1.0: Redpanda + Redis integration, ADR-0021, proven 2026-12-14)
Phase: F6 — v1.0.0 released; Docker phase and waves 2-3 done; publication (making the repo public) waits on Miguel

## Linux check (2026-12-22)
- Clean clone of 72666d2 on Ubuntu 24.04 (WSL2), Node 26.15.1: `make ci` green, 412 tests, 0 failed, 7 skipped (5 PostgreSQL and 2 Redpanda/Redis tests that need containers).
- Found and fixed (E132): `make setup` failed on Linux at the vendored Hurl installer (no Linux asset); it now accepts Hurl 8.1.0 already on PATH.

## Waiting on Miguel
- Make the repository public (sheet says public; wave rule keeps it private) (since 2026-12-01; ref odd/tasks/l18.md T11)

## Proposed next improvements (bigger than a wave-2 fix; not started)
- Persisted read side (ADR-0024 option 2, 1-2 weeks): only if a second server node or a restart-time requirement at 1 M events appears; boot is ~13 s there today.
- Commit-order guard for a second writer process (ADR-0023 option 2): advisory lock per append or reads below the oldest open transaction; needed before running two server processes on one database.
- D3 in the container: vote p95 126.8 ms over 5 min on a quiet machine (D3 amendment 2); the host meets the target (64-80 ms). What is left is the port forward and Node in the WSL VM (D3 amendment 1). The 5 min "slowdown" was machine contention; the heap growth found on the way is fixed (E130).
- Token check: an ES256 verify per request is ~20 % of the server CPU at 200 VU (profile in evidence/d3-amendment-2); caching verified tokens per issuer (expiry still checked) would cut it. Not started; measure first.
- PostgreSQL on Alpine (ADR-0025) may cost ~20 % throughput (4 vs 4 noisy 60 s runs: 1 464 vs 1 892 req/s); re-measure on a quiet machine, ≥ 3 runs each, postgres image alone, before considering a patched Debian image.
- Published feed without the 900 k prebuilt CloudEvents (342 MB at 1 M events, `evidence/volume/snapshot-probe.txt`): keep positions and build the CloudEvent from the log on read; lowers heap and boot. Measure first.

## Blocked
- none

## Next step
- v1.0.0 tagged after the fresh closing review PASS (T18, 2026-12-01). Open debt for a later wave: T16 viewer erasure (ADR-0018). T17 closed in wave 3.

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| K1 | Event store, deciders, projections, shredding, upcasting, asOf, viewer, CS1-CS5, release | done (merged 2026-12-01; v1.0.0 tagged after fresh review PASS, T18) | `make ci` |
| DK | Docker phase (PostgreSQL 17, compose stack, load, 1 M events on Postgres) | partial (D1, D2 done; D3 measured: lag p95 15.7 ms met, vote p95 2.42 s not met; D4 boot 20.2 s not met; D6/D7 decisions in ADR-0023/0024, needs-miguel; docs/docker-phase.md) | `make docker-phase` |
