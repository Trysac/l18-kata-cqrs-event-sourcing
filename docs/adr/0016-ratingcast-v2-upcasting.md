# ADR-0016: RatingCast v2 and upcasting at the store boundary

- Status: accepted · revisable-por-miguel
- Date: 2026-12-01
- Feature: F007 (SPEC §7, CS1)

## Context
SPEC §7 asks for one real schema change with a pure, tested upcaster and a frozen v1 corpus that
must keep loading. The log is immutable, so old events are lifted on read, never rewritten.

## Decision
- `RatingCast` v2 stores `scores` as a list `{ key, value }[]` ordered by key (deterministic
  per-criterion breakdown for CS1). Every other field is unchanged. Other event types stay at v1.
- `packages/domain/src/upcasting.ts` (pure, Node-free): `CURRENT_SCHEMA` per type, one step per
  version (`STEPS[type][v]` lifts v → v+1), `upcast(e)` returns a current event as is, never mutates
  its input and throws on a version newer than the code knows (no silent downgrade).
- `upcastingStore(inner, upcast)` decorates the EventStore port: `readStream`, `readAll`, append
  results and subscriber deliveries are upcast; snapshots, versions and the raw log are untouched.
  `createUseCases` wraps its store with it, so projections, the write index, the stream endpoint
  and the integration translator only see current schemas.
- Deciders keep emitting the domain shape (each type's schema 1, pinned by the decider tests);
  `commit` stores `encode(type, data)`, the same upcaster chain run from schema 1, so writes and
  reads share one translation and new ratings are recorded as v2 (E107).
- The fold (`evolveBallot`) and the integration translator also accept the v1 record
  (`scoreRecord`): defence in depth for code that folds a raw store without the decorator, such as
  the projection unit tests. Ballot state and snapshots keep the record, so scoring is unchanged.
- The published language (AsyncAPI) keeps `scores` as a record; the v2 list stays internal.
- Frozen corpus: `test/fixtures/ratingcast-v1.events.jsonl`, 24 events written by the v1 code,
  pinned by sha256; the oracle is the final leaderboard the v1 code computed over it.

## Consequences
- Every read pays one map over the events; negligible at kata scale, measured in T9.
- A v3 adds one step and bumps `CURRENT_SCHEMA`; the v1 corpus test keeps guarding the chain.
- Alternative rejected: migrate the log in place (copy-and-replace). It breaks the append-only
  guarantee and the asOf replay, and the pglite store would need a forward-only data migration.
