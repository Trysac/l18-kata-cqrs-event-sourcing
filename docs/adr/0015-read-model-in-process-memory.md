# ADR-0015: Read model in process memory, rebuilt at boot (amends ADR-0004)

- Status: accepted · revisable-por-miguel · confirmed (revisado por agente por delegación de Miguel 2026-12-01) · revisit trigger amended by ADR-0020 · amended by ADR-0024 (2026-12-21: revisit when a second node exists or a restart-time requirement is stated, not on the boot replay figure)
- Date: 2026-12-01
- Amends: ADR-0004 (storage bullet only); SPEC §6
- Found by: retroactive E3 diff-reviewer (BLOCK, 2026-12-01)

## Context
ADR-0004 and SPEC §6 put the six projections in tables of schema `read` with one
`projection_checkpoints` row each. The code since E3 (`packages/projections/src/read-model.ts`,
`projector.ts`) keeps them in one in-process read model with one checkpoint per projection in
memory, and replays the log from position 0 at boot. Nothing recorded that change.

## Decision
- Keep the read model in process memory. Each projection keeps its checkpoint in memory;
  `GET /api/v1/projections` exposes them with the lag (ADR-0014).
- Boot and `kata es:rebuild` replay from position 0; the golden test bounds a full rebuild of the
  seed at < 5 s and checks rebuild == incremental for every projection.
- `?minPosition=N` waits up to 2 s on GET queries, as ADR-0004 says (fixed on `fix/read-your-writes`).
- SPEC §6 is amended to say so.

## Consequences
- + One fold function serves the server, the CLI, `asOf` and the replay viewer; no read schema
  migrations.
- − Boot time grows with the log; a second server node would need its own replay.
- Revisit (persisted `read` tables + `projection_checkpoints`) when a second node exists or the
  boot replay of the volume test exceeds 5 s (measured in T9).
- Alternative rejected for v1: persisted read tables — matches ADR-0004 but adds a second copy of
  every view to migrate, with no reader that needs it today.

## Review (2026-12-01)
Verdict: **confirm**, revisado por agente por delegación de Miguel 2026-12-01. A fresh-context reviewer read only SPEC, the ADRs and the code.
Notes:
- All six checkpoints advance together on every apply (`packages/projections/src/read-model.ts`), so per-projection lag cannot diverge today: "one checkpoint per projection" is nominal.
- `?minPosition=` is validated before any wait: a non-numeric value is rejected as invalid input (`packages/application/src/usecases.ts`, `awaitPosition`).
