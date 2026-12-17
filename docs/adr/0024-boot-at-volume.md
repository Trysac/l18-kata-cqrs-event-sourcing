# ADR-0024: Boot under 5 s at 1 M events needs a persisted read side, not a state snapshot (proposal)

- Status: proposed · needs-miguel (revisits accepted ADR-0015 and the boot mechanism of ADR-0020)
- Date: 2026-12-17
- Deciders: Miguel; proposed by the L18 principal engineer (agent) as docker-phase D6

## Context
ADR-0020 set the 5 s boot target on the durable store and chose the mechanism: boot loads a
persisted snapshot of the in-memory state (write index, integration feed, six projections and
their position) and replays the tail. D4 measured boot replay on PostgreSQL 17 at 1 001 805 events:
52.3 s (memory store 11.1 s). D6 was to build that snapshot. Before building it, the snapshot was
measured (`scripts/snapshot-probe.ts`, `evidence/volume/snapshot-probe.txt`, v8 serialization
of the state built from the same replicated log, as plain JSON like PostgreSQL returns it):

| part | v8 size | serialize | deserialize | rebuilt from events instead |
|---|---|---|---|---|
| write index | 250 MB | 1.2 s | 3.8 s | 6.2 s |
| integration feed (900 130 events) | 342 MB | 2.2 s | 3.5 s | 3.8 s |
| six projections | not measured (closure-held state; exporting it is part of the work) | | | 4.8 s (rebuild, memory store) |

The index and the feed alone take 7.3 s to deserialize, before the read model and before moving
about 600 MB or more out of PostgreSQL. A state snapshot cannot meet 5 s at this volume, and it
saves little over rebuilding from events. (`Temporal.Instant` is not the obstacle on PostgreSQL:
the events come back as JSON strings; only the memory store keeps the deciders' Instant objects.)

Boot replay on PostgreSQL is dominated by reading the log, which boot does twice (the index `sync`
and the projector catch-up each read every event).

## Options
1. Build the ADR-0020 snapshot anyway: estimated 10 s or more at 1 M events, plus a 600 MB+
   snapshot to write and store; misses the target.
2. Persisted read side (the ADR-0015 revisit path): projections in tables with their checkpoints,
   the write-side facts the deciders need (handles, slugs, team names, memberships, stream
   versions) in tables or constraints, and the feed `seq` as a column. Boot replays only the tail;
   reads become queries. Meets the target by design; it replaces the in-memory read model (ADR-0015)
   and the write index (ADR-0009) and is the largest change in the repo.
3. Keep the in-memory design and record the 5 s boot target as not met at 1 M events (boot is
   linear in the log); read the log once at boot instead of twice as an in-ADR improvement
   (estimated about half of the 52 s, not measured).

## Recommendation
Option 3 now (it stays inside the accepted ADRs), option 2 only if a second node or a durable
restart at this volume becomes a requirement. Either way ADR-0020's boot mechanism should be
amended, because its snapshot cannot reach its own target.

## Done meanwhile (inside the accepted ADRs)
- Boot reads the log once: `start()` feeds the write index and the read model from the same pages,
  and the projector's catch-up starts at the head (`read-lane.test.ts`, "reads the log once").
  Its effect on the 52 s is measured in the D4 rerun.

## Decision needed
Miguel: choose 2 (and supersede ADR-0015 and the ADR-0020 mechanism) or 3 (amend ADR-0020's
target to "recorded, not gated" at 1 M events).
