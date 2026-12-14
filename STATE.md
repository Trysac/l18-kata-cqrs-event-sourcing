# Kata CQRS + event sourcing — state

Last update: 2026-12-01 (T18: fresh closing review PASS on 16e476b..11d9a11; v1.0.0 tagged)
Phase: F6 + E8 (v1.1.0: Redpanda + Redis integration, ADR-0021, proven 2026-12-14)
Phase: F6 — v1.0.0 released; publication, ADR-0019 and Docker phase wait on Miguel

## Waiting on Miguel
- Make the repository public (sheet says public; wave rule keeps it private) (since 2026-12-01; ref odd/tasks/l18.md T11)
- Authorize the Docker phase (since 2026-12-01; ref odd/tasks/docker-phase.md D1-D4)
- Decide ADR-0019 (CS pre-landed with the base): revert to the contract protocol or label the change group non-comparable to L13; the delegated reviewer returned cannot-confirm (portfolio decision) (since 2026-12-01; ref odd/tasks/l18.md T12)

## Blocked
- none

## Next step
- v1.0.0 tagged after the fresh closing review PASS (T18, 2026-12-01). Open debt for a later wave: T16 viewer erasure (ADR-0018), T17 hardening from the T10 reviews.

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| K1 | Event store, deciders, projections, shredding, upcasting, asOf, viewer, CS1-CS5, release | done (merged 2026-12-01; v1.0.0 tagged after fresh review PASS, T18) | `make ci` |
| DK | Docker phase (PostgreSQL 17, compose stack, load, 1 M events on Postgres) | needs-miguel (autorizar Docker; RAM estimada: 0.65 GB) | `make docker-phase` |
