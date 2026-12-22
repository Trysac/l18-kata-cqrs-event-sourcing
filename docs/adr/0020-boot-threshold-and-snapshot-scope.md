# ADR-0020: Boot threshold on the durable store; snapshots are a store capability (amends ADR-0005, ADR-0015)

- Status: accepted · confirmed (revisado por agente por delegación de Miguel 2026-12-01) · amended by ADR-0024 (2026-12-21: the 5 s boot at 1 M events is recorded, not gated; the persisted state snapshot is dropped, measured too slow to reach it)
- Date: 2026-12-01
- Amends: ADR-0015 (revisit trigger), ADR-0005 (scope)
- Found by: T9 volume test (`evidence/volume/volume.json`); resolves T14 and T15

## Context
`make volume` on 1,001,805 events (882,000 streams, memory store) measured:
- projection rebuild 3,339 ms;
- write-side boot (`createUseCases(...).start()`) 10,323 ms, over the 5 s ADR-0015 trigger;
- heap 2,258 MB;
- one 10,000-event stream: 68.76 ms full fold vs 0.59 ms from a snapshot.

Boot is `sync` (write index plus the integration feed over every event) followed by the projector
catch-up. The projector part is the 3.3 s rebuild, so `sync` takes about 7.0 s (derived:
10.3 − 3.3, not measured apart). The command handlers never read a stream: the write index
(ADR-0009) already holds every aggregate's state, so per-stream snapshots (ADR-0005) cannot speed
up a command or the boot, which folds every stream anyway.

The shipped runtime opens PGlite in memory (ADR-0008, ADR-0017), so a restart starts from an empty
log. Booting over 1 M events only happens in the volume test, which pre-loads the store.

## Decision
- The 5 s boot trigger of ADR-0015 applies to the durable store. It is checked in the Docker-phase
  volume run on PostgreSQL (`odd/tasks/docker-phase.md` D4), where boot loads a persisted snapshot
  (write index, integration feed position, six projections and their global position) and replays
  only the tail. On the in-memory runtime the boot figure is recorded as information.
- ADR-0005 is narrowed: snapshots are a capability of the EventStore port, covered by the port
  contract tests on both adapters and the snapshot == full-fold property test, and measured by
  `make volume`. Command handlers do not save or load them while the write index holds all state.
  They enter the load path with the durable store, as the source of the boot snapshot above.

## Consequences
- \+ T14 and T15 close without a core change; the in-memory runtime keeps one fold path.
- − The 10.3 s / 2.26 GB boot at 1 M events stays in the in-memory runtime (debt, D4).
- − Boot from snapshot needs a serialized write index and read model: work for the Docker phase.
- Alternative rejected for now: a global boot snapshot on the in-memory runtime. It needs that
  serialization (more than two RED/GREEN cycles in the application core) for a store that does
  not survive a restart.

## Review (2026-12-01)

Revisado por agente por delegación de Miguel 2026-12-01: confirm.

Notes:
- Figures match `evidence/volume/volume.json`; the ≈ 7.0 s sync is labelled derived.
- Boot order `serial(sync)` then `projector.start()` (`packages/application/src/usecases.ts:225-227`); `sync` feeds the write index and the integration feed (`:110-130`).
- The only `readStream` in the use cases is the organizer-only `stream()` query (`usecases.ts:705`); commands run against the write index.
- Snapshot port contract on both adapters (`packages/eventstore/test/event-store.contract.test.ts:11-15,111`); snapshot == full fold property in `packages/domain/test/properties.test.ts:79-108`.
- Debt recorded in Consequences and `odd/tasks/docker-phase.md` D4. D4 needs the Docker authorisation, so the 5 s target stays unverified until that run.
