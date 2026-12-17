# Kata CQRS + event sourcing — state

Last update: 2026-12-17 (Docker phase authorized and running: D1, D2 done on PostgreSQL 17; D3, D4 in progress)
Phase: F6 + E8 (v1.1.0: Redpanda + Redis integration, ADR-0021, proven 2026-12-14)
Phase: F6 — v1.0.0 released; publication, ADR-0019 and Docker phase wait on Miguel

## Waiting on Miguel
- Make the repository public (sheet says public; wave rule keeps it private) (since 2026-12-01; ref odd/tasks/l18.md T11)
- Decide ADR-0019 (CS pre-landed with the base): revert to the contract protocol or label the change group non-comparable to L13; the delegated reviewer returned cannot-confirm (portfolio decision) (since 2026-12-01; ref odd/tasks/l18.md T12)

## Blocked
- none

## Next step
- v1.0.0 tagged after the fresh closing review PASS (T18, 2026-12-01). Open debt for a later wave: T16 viewer erasure (ADR-0018), T17 hardening from the T10 reviews.

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| K1 | Event store, deciders, projections, shredding, upcasting, asOf, viewer, CS1-CS5, release | done (merged 2026-12-01; v1.0.0 tagged after fresh review PASS, T18) | `make ci` |
| DK | Docker phase (PostgreSQL 17, compose stack, load, 1 M events on Postgres) | in-progress (authorized 2026-12-17; D1, D2 done; docs/docker-phase.md) | `make docker-phase` |
