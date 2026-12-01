# ADR-0007: asOf served by bounded in-memory replay

- Status: accepted
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Context
`GET /jams/{slug}/leaderboard?asOf=` (extension) can be served by replaying events up to the
instant, or by a temporal projection (rows with validity ranges).

## Decision
Bounded replay: read the events of the jam's streams with `recorded_at <= asOf` and fold the
`leaderboard` reducer in memory. Simple, exact, and reuses the projection code. The 1 M-event
volume test records its cost; a temporal projection is the documented upgrade path.
