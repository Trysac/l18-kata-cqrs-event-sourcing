# Kata CQRS + event sourcing — state

Last update: 2026-12-01 (T12: ADR-0002, 0008, 0015, 0017, 0018 confirmed by delegated agent review; make ci OK)
Phase: F1 — Event store, deciders and projections green on the KataJam suite

## Waiting on Miguel
- Make the repository public (sheet says public; wave rule keeps it private) (since 2026-12-01; ref odd/tasks/l18.md T11)
- Authorize the Docker phase (since 2026-12-01; ref odd/tasks/docker-phase.md D1-D4)
- Confirm or overrule the `revisable-por-miguel` ADRs 0014, 0016 and 0019 (0019: CS built with the base, change branches only turn them on); 0002, 0008, 0015, 0017 and 0018 were confirmed by an agent by Miguel's delegation on 2026-12-01 (since 2026-12-01; ref odd/tasks/l18.md T12)

## Blocked
- none

## Next step
- T9: volume test, kata-metrics, docs, READMEs (SPEC S8, S9).

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| K1 | Event store, deciders, projections, shredding, upcasting, asOf, viewer, CS1-CS5, release | in-progress | `make ci` |
| DK | Docker phase (PostgreSQL 17, compose stack, load, 1 M events on Postgres) | needs-miguel (autorizar Docker; RAM estimada: 0.65 GB) | `make docker-phase` |
