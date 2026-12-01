# Kata CQRS + event sourcing — state

Last update: 2026-12-01 (T8 done: CS1-CS5 applied and measured, make ci OK 310 tests, --suite all OK on hurl 8.1.0; T13 done)
Phase: F1 — Event store, deciders and projections green on the KataJam suite

## Waiting on Miguel
- Make the repository public (sheet says public; wave rule keeps it private) (since 2026-12-01; ref odd/tasks/l18.md T11)
- Authorize the Docker phase (since 2026-12-01; ref odd/tasks/docker-phase.md D1-D4)
- Confirm or overrule the `revisable-por-miguel` ADRs 0002, 0008, 0014, 0015, 0016, 0017, 0018 and 0019 (0015: read model in memory instead of `read` tables; 0017: master key only in process memory; 0018: SHA-256 hasher wired only by the server; 0019: CS built with the base, change branches only turn them on) (since 2026-12-01; ref odd/tasks/l18.md T12)
- Fresh-context re-review of CS2-CS5 (reviewed inline only; subagent budget used) (since 2026-12-01; ref odd/tasks/l18.md T8)

## Blocked
- none

## Next step
- T9: volume test, kata-metrics, docs, READMEs (SPEC S8, S9).

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| K1 | Event store, deciders, projections, shredding, upcasting, asOf, viewer, CS1-CS5, release | in-progress | `make ci` |
| DK | Docker phase (PostgreSQL 17, compose stack, load, 1 M events on Postgres) | needs-miguel (autorizar Docker; RAM estimada: 0.65 GB) | `make docker-phase` |
