# ADR-0002: Ship an in-memory reference oracle to verify the suite

- Status: accepted
- Date: 2026-11-20
- Deciders: R2-spec principal engineer (agent) · `revisable-por-miguel`

## Context and problem statement

The family sheet asks for 46 Hurl scenarios and five change scenarios, but no kata exists yet.
An acceptance suite that has never run against anything is a guess: wrong expected numbers,
impossible flows or contradictory rules would only surface when L13 starts, and then every kata
pays for it.

## Decision drivers

- Every scenario must be proven executable before any kata consumes it.
- The oracle must not become a sixth kata nor bias the comparison.
- No Docker, no database (protocol §3.0).

## Considered options

1. No implementation; review the scenarios by reading them.
2. A minimal in-memory **reference oracle** in `reference/`, Node 26 with native TypeScript and
   `node:http` (no framework), validating requests with the published JSON Schemas.
3. Build L13 first and validate the suite with it.

## Decision

Option 2. The oracle is a test fixture of the contract: one domain module, no architecture,
no persistence, `architecture: "reference"` in `/api/v1/meta`. It implements the base rules and
CS1-CS5 so the change scenarios are verified too. `make ci` runs the 46 + 13 scenarios against
it, plus a response-conformance test that walks every OpenAPI operation.

## Consequences

- Good: the suite is green on a real implementation from day one (59 files, 752 requests in
  under 1 s); hand-derived numbers (KJ-43, CS1, CS2) are cross-checked by a second computation.
- Good: the oracle hosts the seeded faults that measure the suite itself (ADR-0008).
- Bad: one more codebase to keep in sync; mitigated because it validates bodies with the same
  schemas and the contract test fails on any undocumented status or shape.
- It is **not** a baseline for metrics: katas compare against the layered control of L13.

## Validation

`make ci` (steps `contracts`, `unit`, `conformance`, `suite-mutation`).
