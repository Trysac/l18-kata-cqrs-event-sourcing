# ADR-0003: Aggregates as functional deciders

- Status: accepted
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Context
The replay viewer runs in the browser and must replay the same rules as the server (sheet §6,
§13). Class aggregates that record events (L13) mix state, rules and I/O expectations.

## Decision
Each aggregate is a decider: `initialState`, `decide(command, state) → Event[]` (throws a
`DomainError` with the spec problem code) and `evolve(state, event) → state`. Pure TypeScript,
no Node imports, enforced by `deciders-are-pure` in `.dependency-cruiser.cjs`. Command handlers
in `packages/application` load the stream (from a snapshot when present), fold with `evolve`,
call `decide`, and append with the expected version.

## Consequences
- + Given-events / when-command / then-events tests need no mocks; mutation testing is cheap.
- + The viewer bundles the same code.
- − Cross-stream rules (one rating per rater, team membership) live in the handler, which reads
  other streams' state; documented per rule in the code.
