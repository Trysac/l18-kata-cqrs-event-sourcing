# ADR-0008: Measure the acceptance suite with seeded faults

- Status: accepted
- Date: 2026-11-20
- Deciders: R2-spec principal engineer (agent)

## Context and problem statement

A suite that passes against the oracle proves the scenarios are consistent, not that they
catch mistakes. The katas will be compared on "scenarios green"; a weak suite would make every
architecture look equally correct.

## Considered options

1. Trust code review of the scenarios.
2. StrykerJS on the oracle (mutates code, measures unit tests, not Hurl).
3. **Seeded faults**: named, realistic bugs switchable in the oracle (test mode only), and a
   script that runs the whole Hurl suite once per fault and requires at least one failure.

## Decision

Option 3 (`scripts/suite-mutation.ts`, `KNOWN_FAULTS` in `reference/src/server.ts`): theme leak,
phase skip, no grace period, flat judge weight, self-rating allowed, conflicts ignored, no
Bayesian adjustment, idempotency ignored, no team limit, AI policy ignored, results recomputed on read, pseudonym leak. It is the same idea as R1's `AFORO_QA_BUGS`. Every
new rule should add a fault.

## Consequences

- Good: a measured "suite mutation score" (12/12 = 100 % at v1.0.0) published in `evidence/`.
  After the architecture review four faults were added for I3 (`no-team-limit`), I5
  (`ai-policy-ignored`), I8 (`results-on-read`) and I9 (`pseudonym-leak`).
- Bad: eight conditionals in the oracle; inert unless `KATAJAM_TEST_MODE=true` and
  `KATAJAM_FAULTS` names them.

## Validation

`make ci` step `suite-mutation` fails if any fault survives.
