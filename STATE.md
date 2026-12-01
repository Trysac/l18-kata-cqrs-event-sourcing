# Kata CQRS + event sourcing — state

Last update: 2026-12-01 (E3 read side green: 163 tests, lines 92.9 %, hurl-lite base 46/46 + CS 13/13 + prod-mode, ADR-0012)
Phase: F1 — Event store, deciders and projections green on the KataJam suite

## Waiting on Miguel
- Make the repository public (sheet says public; wave rule keeps it private) (since 2026-12-01; ref odd/tasks/l18.md T11)
- Authorize the Docker phase (since 2026-12-01; ref odd/tasks/docker-phase.md D1-D4)
- Confirm or overrule the `revisable-por-miguel` ADRs 0002 and 0008 (since 2026-12-01; ref odd/tasks/l18.md T12)
- Authorize the Hurl 8.1.0 download; conformance runs meanwhile on hurl-lite, ADR-0011 (since 2026-12-01; ref odd/tasks/l18.md T13)

## Blocked
- none

## Next step
- T5: CLI es:rebuild, es:replay, es:inspect.

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| K1 | Event store, deciders, projections, shredding, upcasting, asOf, viewer, CS1-CS5, release | in-progress | `make ci` |
| DK | Docker phase (PostgreSQL 17, compose stack, load, 1 M events on Postgres) | needs-miguel (autorizar Docker; RAM estimada: 0.65 GB) | `make docker-phase` |
