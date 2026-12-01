# Kata CQRS + event sourcing — state

Last update: 2026-12-01 (T9 done: volume test, kata-metrics, READMEs; make ci OK 331 tests)
Phase: F1 — Event store, deciders and projections green on the KataJam suite

## Waiting on Miguel
- Make the repository public (sheet says public; wave rule keeps it private) (since 2026-12-01; ref odd/tasks/l18.md T11)
- Authorize the Docker phase (since 2026-12-01; ref odd/tasks/docker-phase.md D1-D4)
- Confirm or overrule the `revisable-por-miguel` ADRs 0014, 0016 and 0019 (0019: CS built with the base, change branches only turn them on); 0002, 0008, 0015, 0017 and 0018 were confirmed by an agent by Miguel's delegation on 2026-12-01 (since 2026-12-01; ref odd/tasks/l18.md T12)
- Revisit ADR-0015: boot replay 10.3 s at 1 M events, over the 5 s threshold (since 2026-12-01; ref odd/tasks/l18.md T14)
- Implement or supersede ADR-0005: snapshots not used by the command handlers (since 2026-12-01; ref odd/tasks/l18.md T15)

## Blocked
- none

## Next step
- Delegated review of ADR-0012, 0013, 0014, 0016, 0019 (gestor request), then T10: reviews, v1.0.0, handoff.

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| K1 | Event store, deciders, projections, shredding, upcasting, asOf, viewer, CS1-CS5, release | in-progress | `make ci` |
| DK | Docker phase (PostgreSQL 17, compose stack, load, 1 M events on Postgres) | needs-miguel (autorizar Docker; RAM estimada: 0.65 GB) | `make docker-phase` |
