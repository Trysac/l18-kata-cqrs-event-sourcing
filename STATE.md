# Kata CQRS + event sourcing — state

Last update: 2026-12-21 (wave 2 done: ADR-0023 and ADR-0024 accepted; final image acceptance 59/59; D3 1 336.9 req/s, vote p95 2.42 s -> 302 ms (host 61-92 ms), lag p95 215 ms; D4 boot 20.2 -> 14.0 s, recorded not gated; E125-E127 fixed)
Phase: F6 + E8 (v1.1.0: Redpanda + Redis integration, ADR-0021, proven 2026-12-14)
Phase: F6 — v1.0.0 released; publication, ADR-0019 and Docker phase wait on Miguel

## Waiting on Miguel
- Make the repository public (sheet says public; wave rule keeps it private) (since 2026-12-01; ref odd/tasks/l18.md T11)
- Decide ADR-0019 (CS pre-landed with the base): revert to the contract protocol or label the change group non-comparable to L13; the delegated reviewer returned cannot-confirm (portfolio decision) (since 2026-12-01; ref odd/tasks/l18.md T12)

## Proposed next improvements (bigger than a wave-2 fix; not started)
- Persisted read side (ADR-0024 option 2, 1-2 weeks): only if a second server node or a restart-time requirement at 1 M events appears; boot is ~13 s there today.
- Commit-order guard for a second writer process (ADR-0023 option 2): advisory lock per append or reads below the oldest open transaction; needed before running two server processes on one database.
- D3 vote p95 in the container (302 ms) vs on the host (61-92 ms) for the same code: break the gap down (container CPU, Docker Desktop port forward, k6 location) before tuning more; the lane is not the cause (lock-free reads are slower too).
- The dispatcher still runs once per HTTP response (collapsed since E127): a timer or an append listener would take it off the request path.
- Published feed without the 900 k prebuilt CloudEvents (342 MB at 1 M events, `evidence/volume/snapshot-probe.txt`): keep positions and build the CloudEvent from the log on read; lowers heap and boot. Measure first.
- T17 rest (odd/tasks/l18.md): count and log webhook give-ups and queue overflow (C1), per-stream 23505 attribution in multi-stream batches (C2), depcruise rule for `cli/` (A10).

## Blocked
- none

## Next step
- v1.0.0 tagged after the fresh closing review PASS (T18, 2026-12-01). Open debt for a later wave: T16 viewer erasure (ADR-0018), T17 hardening from the T10 reviews.

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| K1 | Event store, deciders, projections, shredding, upcasting, asOf, viewer, CS1-CS5, release | done (merged 2026-12-01; v1.0.0 tagged after fresh review PASS, T18) | `make ci` |
| DK | Docker phase (PostgreSQL 17, compose stack, load, 1 M events on Postgres) | partial (D1, D2 done; D3 measured: lag p95 15.7 ms met, vote p95 2.42 s not met; D4 boot 20.2 s not met; D6/D7 decisions in ADR-0023/0024, needs-miguel; docs/docker-phase.md) | `make docker-phase` |
