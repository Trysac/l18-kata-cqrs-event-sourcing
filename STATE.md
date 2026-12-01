# Kata CQRS + event sourcing — state

Last update: 2026-12-01 (T10 merged: three reviews and resolution; make ci OK 332 tests; v1.0.0 retenido hasta revisión fresca de 16e476b..HEAD + SPEC)
Phase: F6 — v1.0.0 merged, tag held for a fresh closing review; review, publication, ADR-0019 and Docker phase wait on Miguel

## Waiting on Miguel
- v1.0.0 retenido hasta revisión fresca de 16e476b..HEAD + SPEC: the T10 closing review was inline (subagent cap 12/12); authorize a read-only review session, which tags on PASS (since 2026-12-01; ref odd/tasks/l18.md T18)
- Make the repository public (sheet says public; wave rule keeps it private) (since 2026-12-01; ref odd/tasks/l18.md T11)
- Authorize the Docker phase (since 2026-12-01; ref odd/tasks/docker-phase.md D1-D4)
- Decide ADR-0019 (CS pre-landed with the base): revert to the contract protocol or label the change group non-comparable to L13; the delegated reviewer returned cannot-confirm (portfolio decision) (since 2026-12-01; ref odd/tasks/l18.md T12)

## Blocked
- none

## Next step
- Stop: tag v1.0.0 only after a fresh PASS (T18). Open debt for a later wave: T16 viewer erasure (ADR-0018), T17 hardening from the T10 reviews.

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| K1 | Event store, deciders, projections, shredding, upcasting, asOf, viewer, CS1-CS5, release | done (merged 2026-12-01; tag v1.0.0 held, T18) | `make ci` |
| DK | Docker phase (PostgreSQL 17, compose stack, load, 1 M events on Postgres) | needs-miguel (autorizar Docker; RAM estimada: 0.65 GB) | `make docker-phase` |
