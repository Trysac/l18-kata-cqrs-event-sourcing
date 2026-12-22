# ADR-0024: Boot at 1 M events stays an in-memory replay; the 5 s target is recorded, not gated

- Status: accepted (2026-12-21, green light from Miguel for wave-2 backlog item 4) · amends ADR-0020 (boot mechanism and the 5 s gate) and ADR-0015 (revisit trigger)
- Date: 2026-12-17 (proposal, needs-miguel), 2026-12-21 (decision, measured improvements)
- Deciders: Miguel (accepted); measured by the L18 principal engineer (agent) as docker-phase D6

## Context
ADR-0020 set a 5 s boot target on the durable store and chose its mechanism: load a persisted
snapshot of the in-memory state (write index, integration feed, six projections) and replay the
tail. D4 (2026-12-17) measured the boot replay on PostgreSQL 17 at 1 001 805 events: 52.3 s, then
20.2 s once boot read the log once (final image `a12ce0a`). Before building the snapshot it was
measured (`scripts/snapshot-probe.ts`, `evidence/volume/snapshot-probe.txt`): a v8 snapshot of the
write index is 250 MB and takes 3.8 s to deserialize, the feed 342 MB and 3.5 s; 7.3 s before the
read model and before moving 600 MB+ out of PostgreSQL.

Wave 2 split the boot itself (`scripts/boot-probe.ts`, `evidence/wave2/boot-probe.txt`, every run
under the conformance lock): **reading the 1 M events through the driver alone takes 6.8-9.8 s**
(no fold), and a CPU profile of the boot put 15.8 % of the samples in `isoSecond` (Temporal
parsing every stored instant), 13.9 % in the driver's row parsing and 10.3 % in GC.

## Options
1. Build the ADR-0020 state snapshot: 7.3 s of deserialization alone, plus the read model and the
   transfer; misses the target. About 2 days.
2. Persisted read side: projections in tables with checkpoints, the write-side facts (handles,
   slugs, team names, memberships, stream versions) in tables or constraints, the feed `seq` as a
   column; boot replays only the tail, reads become queries. Meets 5 s by design. Replaces ADR-0015
   and the write index of ADR-0009/ADR-0023, reworks every query, the CLI and the viewer fold path:
   about 1-2 weeks, the largest change in the repo, and it trades the measured read path
   (leaderboard p95 tens of ms from memory) for database queries.
3. **Keep the in-memory replay, make it cheaper, record the 5 s target at 1 M events as
   information, not as a gate** (chosen). Any design that replays the log at boot is bounded below
   by the read alone (6.8-9.8 s), so no tuning of the fold can reach 5 s; only option 2 can.

## Decision
- Option 3. The boot replays the log into the write index, the feed and the read model in one
  pass (as since `a12ce0a`), and now:
  - requests the next 5 000-event page before folding the current one, so PostgreSQL and the
    driver's parsing overlap the fold;
  - `isoSecond` cuts the fraction of canonical UTC strings (what the log stores) instead of parsing
    them with Temporal; any other input (offsets, leap second, out-of-range fields) still goes
    through Temporal, so results and errors are Temporal's (property test on 2 000 instants plus
    edge cases, `packages/domain/test/time.test.ts`).
- ADR-0020 is amended: the 5 s boot at 1 M events is measured and recorded in every D4 run, not a
  gate, and the snapshot mechanism is dropped (measured too slow to reach its own target).
- ADR-0015 is amended: the revisit trigger is no longer "boot replay > 5 s"; it is a second server
  node, or a stated restart-time requirement for logs of this size. Then option 2.

## Measured (`scripts/boot-probe.ts`, 1 001 805 events, PostgreSQL 17 on the compose stack, host)

| boot path | run 1 | run 2 |
|---|---|---|
| before: 1 000-event pages, read then fold (`3d8791c`) | 19 259 ms | 19 322 ms |
| + 5 000-event pages, next page prefetched | 16 182 ms | 16 112 ms |
| + `isoSecond` fast path (this ADR) | 13 746 ms | 12 742 ms |
| reading the log only (driver, no fold), same sessions | 6 763-9 752 ms | |
| target | < 5 000 ms (recorded, not gated) | |

D4 on the final wave-2 code (`scripts/volume.ts --store postgres`, the figure ADR-0020 tracks):
boot replay 14.0 s (20.2 s at `a12ce0a`), rebuild 11.2 s, heap 2 402 MB (`docs/docker-phase.md`).

## Consequences
- + Boot about a third faster at 1 M events with two small, tested changes; the read path, the
  single fold function (server, CLI, `asOf`, viewer) and ADR-0023's lane are unchanged.
- + `isoSecond` is cheaper everywhere (responses, feed), not only at boot.
- - Boot stays linear in the log: about 13 s at 1 M events on this laptop, more on a slower disk or
  a remote database. A restart is that long a readiness gap.
- - Option 2 remains the path if a second node or a restart-time requirement appears; the cost
  estimate above stands.
