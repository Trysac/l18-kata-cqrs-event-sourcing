# ADR-0001: Own event store on PostgreSQL, not KurrentDB or Emmett

- Status: accepted
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Context
The sheet asks for an event store "sin dependencias de un producto de event store". Options with
their status as of 2026-12 (names and licensing to be re-verified at release, sheet §10):
KurrentDB (formerly EventStoreDB, separate server, needs Docker), Emmett (TypeScript library by
Oskar Dudycz, Postgres via Pongo/Dumbo), Marten (.NET only).

## Decision
A small own store in `packages/eventstore`: one `events` table with
`UNIQUE(stream_id, stream_version)`, global position `bigserial`, insert-only, snapshots and a
subscription by global position. One port, two adapters (memory, SQL via Kysely on PGlite now,
PostgreSQL 17 in the Docker phase). Both run the same contract suite.

## Consequences
- + No extra server, works offline with PGlite, every mechanism is visible and measurable.
- + Same database as the read models (ADR-0004), so no distributed transaction.
- − We own correctness of concurrency and subscription; covered by the 50-writer test and the
  golden rebuild test.
- − No built-in competing consumers; the projection runner is single-instance in v1.
