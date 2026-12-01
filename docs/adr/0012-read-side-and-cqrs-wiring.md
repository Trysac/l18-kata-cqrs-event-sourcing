# ADR-0012: Read side, published feed and CQRS wiring of the server

- Status: accepted, revisable-por-miguel
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Context
F003/F004 connect the deciders (ADR-0003) and the event store (ADR-0001) to the REST contract.
Commands need cross-aggregate checks (ADR-0009), and queries are served from projections. The
suite reads `/__test__/events` as a contiguous `seq` feed and resets state between files.

## Decision
- Commands: the write index (ADR-0009) is fed from the same batches as the store; within one batch
  events are grouped per stream and appended atomically. "System" transitions stay lazy (ADR-0010).
- Queries: the projector applies the log after a global position. A command response waits for the
  projector only up to the head it wrote (`waitFor` bound), so reads after your own write are
  consistent; other reads are eventual.
- Every REST response carries `X-Consistency: eventual` and `X-Projection-Position: <global
  position>`; `/api/v1/meta` reports `consistency: "eventual"`.
- Published feed: integration CloudEvents get a contiguous `seq` (1, 2, …) independent of the store's
  global position, and ids `evt_` + 6-digit seq.
- Integration dispatch: the log is the outbox. `LogDispatcher` keeps an in-memory cursor on the
  published seq and hands each event to the notifiers in order; a failure leaves the cursor before
  the event, so delivery is at least once while the process runs. A fresh process starts at the head.
- Test reset: use cases are rebuilt behind a delegate; the memory store is replaced, and PGlite runs
  `truncate table events, snapshots restart identity` (test mode only; the row triggers keep the
  table insert-only for UPDATE/DELETE).

## Consequences
- Contract suites pass in process (base 46/46, CS 13/13, prod-mode) with hurl-lite (ADR-0011).
- A restart skips undelivered events: a durable dispatcher cursor is a docker-phase task
  (`odd/tasks/docker-phase.md`).
- TRUNCATE bypasses the insert-only triggers; it is reachable only through the test-mode reset.
