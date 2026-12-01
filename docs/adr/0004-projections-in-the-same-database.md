# ADR-0004: Projections in the same database, checkpointed, eventual by default

- Status: accepted · amended by ADR-0012, ADR-0015
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Context
CQRS read models can live anywhere. A second database adds operations without adding what this
kata measures. The common suite is black-box and reads right after writing.

## Decision
- Projections are pure reducers in `packages/projections`; a runner applies events in global
  order and stores one checkpoint per projection in `projection_checkpoints`. Read tables live in
  the same database (schema `read` on PostgreSQL; prefixed tables on PGlite memory).
- Reads answer `X-Consistency: eventual` and `X-Projection-Position`. `?minPosition=N` makes the
  query wait up to 2 s for the checkpoint (read-your-writes). In test mode the API waits for the
  position of the last write of the same process, so the suite does not need retries.
- Sheet mentions u140-pg-job-queue to spread work; v1 runs one runner in process (single node),
  the queue is recorded as not needed until more than one node exists.

## Consequences
- + Rebuild is `truncate + replay`; golden test checks rebuild == incremental.
- − Test-mode wait hides the lag from the suite; the lag is measured separately (metrics).
