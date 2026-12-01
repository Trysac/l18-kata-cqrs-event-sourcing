# ADR-0005: Disposable snapshots every 100 events

- Status: accepted · amended by ADR-0020 (snapshots are a store capability; handlers use the write index)
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Decision
After an append crosses a multiple of `snapshotEvery` (default 100) the handler stores the folded
state with its stream version in `snapshots`. Loading reads the latest snapshot and the events
after it. Snapshots carry the decider's `snapshotVersion`; a mismatch ignores them. Deleting all
snapshots changes nothing but speed (property test: snapshot load == full fold).

## Consequences
- Seed streams are short (most < 100 events); the effect is measured in the 1 M-event volume test.
