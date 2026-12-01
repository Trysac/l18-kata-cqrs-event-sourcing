# ADR-0009: What "immutable results" (I8) means for a black-box suite

- Status: accepted
- Date: 2026-11-20
- Deciders: R2-spec principal engineer (agent) · `revisable-por-miguel`

## Context and problem statement

The architecture review found that no scenario could fail for an implementation that recomputes
the final leaderboard on every read: after publication every input that feeds the score is
frozen by other rules (ratings and conflicts are `409 rating-closed`, CS5 keeps the ratings of
deleted participants). If inputs cannot change, "computed once" and "recomputed with the same
inputs" are indistinguishable through HTTP.

## Considered options

1. Add a test-only endpoint that mutates ratings after publication.
2. Make some input mutable after publication only to observe I8.
3. Define I8 as **observable stability** and pin everything that a recompute-on-read
   implementation typically gets wrong.

## Decision

Option 3. Options 1 and 2 would change the domain only to test it. I8 is verified as: the same
`publishedAt` (the instant of the transition, the scheduled `judgingEndsAt` when it happened on
its own) and the same values on every read, across the passage of time, `archived`, and
participant deletion (KJ-45, CS5-03). The seeded fault `results-on-read` (a recompute that stamps
the read time) is detected by KJ-45.

## Consequences

- Good: no test-only mutation of the domain; the suite measures what a client can observe.
- Bad: an implementation that recomputes from frozen inputs passes — which is correct, because no
  client can tell the difference. Katas whose architecture recomputes (CQRS projections) should
  say so in their ADRs; the cost shows up in the load metrics, not in conformance.

## Validation

KJ-45, CS5-03 and the `results-on-read` fault in `make ci` (suite mutation).
