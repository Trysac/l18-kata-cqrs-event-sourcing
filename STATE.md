# Kata CQRS + event sourcing — state

Last update: 2026-12-01 (F007 upcasting RatingCast v1->v2, ADR-0016; make ci OK, 201 tests; diff-reviewer PASS)
Phase: F1 — Event store, deciders and projections green on the KataJam suite

## Waiting on Miguel
- Make the repository public (sheet says public; wave rule keeps it private) (since 2026-12-01; ref odd/tasks/l18.md T11)
- Authorize the Docker phase (since 2026-12-01; ref odd/tasks/docker-phase.md D1-D4)
- Confirm or overrule the `revisable-por-miguel` ADRs 0002, 0008, 0014 and 0015 (0015: read model in memory instead of `read` tables) (since 2026-12-01; ref odd/tasks/l18.md T12)
- Authorize the Hurl 8.1.0 download; conformance runs meanwhile on hurl-lite, ADR-0011 (since 2026-12-01; ref odd/tasks/l18.md T13)

## Blocked
- none

## Next step
- T6: crypto-shredding (F008, ADR-0006, SPEC §7).

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| K1 | Event store, deciders, projections, shredding, upcasting, asOf, viewer, CS1-CS5, release | in-progress | `make ci` |
| DK | Docker phase (PostgreSQL 17, compose stack, load, 1 M events on Postgres) | needs-miguel (autorizar Docker; RAM estimada: 0.65 GB) | `make docker-phase` |
