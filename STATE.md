# Kata CQRS + event sourcing — state

Last update: 2026-12-01 (E2 deciders green: 111 domain tests, coverage 99.7 % statements, ADR-0009 and ADR-0010)
Phase: F1 — Event store, deciders and projections green on the KataJam suite

## Waiting on Miguel
- Make the repository public (sheet says public; wave rule keeps it private) (since 2026-12-01; ref odd/tasks/l18.md T11)
- Authorize the Docker phase (since 2026-12-01; ref odd/tasks/docker-phase.md D1-D4)
- Confirm or overrule the `revisable-por-miguel` ADRs 0002 and 0008 (since 2026-12-01; ref odd/tasks/l18.md T12)
- Authorize the Hurl 8.1.0 download; conformance runs meanwhile on hurl-lite, ADR-0011 (since 2026-12-01; ref odd/tasks/l18.md T13)

## Blocked
- none

## Next step
- E3: projection runner, six projections, application handlers and REST server green on the base suite (T4).

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| K1 | Event store, deciders, projections, shredding, upcasting, asOf, viewer, CS1-CS5, release | in-progress | `make ci` |
| DK | Docker phase (PostgreSQL 17, compose stack, load, 1 M events on Postgres) | needs-miguel (autorizar Docker; RAM estimada: 0.65 GB) | `make docker-phase` |
