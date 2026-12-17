# Kata CQRS + event sourcing — state

Last update: 2026-12-17 (Docker phase on final image a12ce0a: acceptance 59/59; D3 lag met, vote p95 not met (ADR-0023); D4 boot 20.2 s, not met (ADR-0024))
Phase: F6 + E8 (v1.1.0: Redpanda + Redis integration, ADR-0021, proven 2026-12-14)
Phase: F6 — v1.0.0 released; publication, ADR-0019 and Docker phase wait on Miguel

## Waiting on Miguel
- Make the repository public (sheet says public; wave rule keeps it private) (since 2026-12-01; ref odd/tasks/l18.md T11)
- Decide ADR-0019 (CS pre-landed with the base): revert to the contract protocol or label the change group non-comparable to L13; the delegated reviewer returned cannot-confirm (portfolio decision) (since 2026-12-01; ref odd/tasks/l18.md T12)
- Decide ADR-0023 (parallel ballot commands, amends ADR-0009): the D3 vote target (p95 < 100 ms at 200 VU) is not reachable with single-file commands (since 2026-12-17; ref odd/tasks/docker-phase.md D7)
- Decide ADR-0024 (boot < 5 s at 1 M events): a state snapshot measured too slow; persisted read side (revisits ADR-0015/0020) or record the target as not gated (since 2026-12-17; ref odd/tasks/docker-phase.md D6)

## Blocked
- none

## Next step
- v1.0.0 tagged after the fresh closing review PASS (T18, 2026-12-01). Open debt for a later wave: T16 viewer erasure (ADR-0018), T17 hardening from the T10 reviews.

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| K1 | Event store, deciders, projections, shredding, upcasting, asOf, viewer, CS1-CS5, release | done (merged 2026-12-01; v1.0.0 tagged after fresh review PASS, T18) | `make ci` |
| DK | Docker phase (PostgreSQL 17, compose stack, load, 1 M events on Postgres) | partial (D1, D2 done; D3 measured: lag p95 15.7 ms met, vote p95 2.42 s not met; D4 boot 20.2 s not met; D6/D7 decisions in ADR-0023/0024, needs-miguel; docs/docker-phase.md) | `make docker-phase` |
