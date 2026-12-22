# ADR-0009: Write-side index plus a per-process command mutex for cross-stream facts

- Status: accepted · amended by ADR-0023 (2026-12-21: only commands that create or change cross-stream facts run one at a time; ballot commands share the lane and are group-committed)
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Context
Some rules span streams: a handle is unique, a participant is in one team per jam, a team name is
unique per jam, a jam slug is unique. Deciders are pure (ADR-0003) and cannot query.

## Decision
- The handler reads these facts from a small write-side index (`slugTaken`, `actorTeamId`,
  `nameTaken`, handle holder, `targetTeamId`) kept in the same transaction as the append, and
  passes them to the decider as arguments.
- Commands run one at a time per process behind an async mutex, so a fact read cannot go stale
  before the append. Optimistic concurrency (expected version) still guards each stream.
- Read models are never used to decide; they may lag.

## Consequences
- Single-writer throughput; enough for the kata and the 1 M-event volume test.
- Several instances would need a DB constraint or advisory lock instead; out of scope.
