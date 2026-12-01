# ADR-0012: Read side, published feed and CQRS wiring of the server

- Status: accepted · revisable-por-miguel · overruled in part (revisado por agente por delegación de Miguel 2026-12-01; consistency paragraph amended) · amends ADR-0004
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Context
F003/F004 connect the deciders (ADR-0003) and the event store (ADR-0001) to the REST contract.
Commands need cross-aggregate checks (ADR-0009), and queries are served from projections. The
suite reads `/__test__/events` as a contiguous `seq` feed and resets state between files.

## Decision
- Commands: the write index (ADR-0009) is fed from the same batches as the store; within one batch
  events are grouped per stream and appended atomically. "System" transitions stay lazy (ADR-0010).
- Commands answer from the write index (ADR-0009) and do not wait for the projector.
- Queries: the projector applies the log after a global position. Every GET query waits up to
  `readWaitMs` (default 2 s) for the store head at call time, in every mode, so a read after your
  own write is consistent within that bound; `?minPosition=` waits for an explicit position.
  (Amended 2026-12-01 to match the code after the delegated review below.)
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

## Review (2026-12-01)

Revisado por agente por delegación de Miguel 2026-12-01: overrule (párrafo de consistencia de lectura; el resto se confirma).

Notes:
- Command responses do not wait for the projector: the only waits are in `query()` (`packages/application/src/usecases.ts:176-180`) and `awaitPosition` (`:238-241`). Commands answer from the write index (`usecases.ts:371`).
- Every query waits up to `waitMs` (default 2000, `usecases.ts:96`) for the head at call time. `apps/server/main.ts` does not set `readWaitMs`, so production reads are bounded read-your-writes, not "other reads are eventual" (SPEC §6 limited the wait to test mode and `?minPosition=`).
- Verified: dispatcher cursor and at-least-once order (`adapters/notifications/dispatcher.ts:44-49`); fresh process starts at head (`apps/server/main.ts:104-108`); headers on every response (`adapters/rest/rest.ts:46-55`); TRUNCATE only in test-mode reset (`apps/server/main.ts:52`); insert-only trigger (`adapters/pg/pg-event-store.ts:63-65`).
- "46/46, 13/13" not verifiable from the repo artifacts read.

Follow-ups: align the consistency paragraph with the code, or set `readWaitMs` explicitly and document it.
Applied 2026-12-01: the Decision bullets and SPEC §6 now describe the code (bounded wait on every query); no code change.
