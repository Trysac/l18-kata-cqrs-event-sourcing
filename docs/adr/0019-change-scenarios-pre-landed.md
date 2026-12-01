# ADR-0019: Change scenarios were built with the base; each change branch turns one on and measures it

- Status: accepted · revisable-por-miguel (deviates from the "change after base" measurement intent)
- Date: 2026-12-01
- Feature: F010 (SPEC §2, contract `change-scenarios/README.md`)

## Context
The protocol applies CS1-CS5 one by one on `change/csN` after the base suite is green, so that
the diff of each branch measures what a change costs in this architecture. The vendored contract
(spec-v1.0.0) already publishes every CS field, endpoint and event: `aiUsageCriterion`,
`judgeWeights`, `judgeType` (also used by the seed), webhooks, `DeadlineExtended`,
`ParticipantDeleted`. The deciders (0827af5) and the REST adapter (a44e087) were written against
that whole contract, so the CS behaviour landed with the base. `kata.config.json` was left with
no applied scenario, so `/meta` advertised none, and `make conformance` did not run the CS files
on the Hurl binary. In-process hurl-lite runs of all CS files already passed
(`apps/server/test/conformance-flow.test.ts`).

## Decision
- Each `change/csN` branch adds the scenario to `kata.config.json` (RED: `test/change-scenarios/
  csN.test.ts` checks the config, `/meta` and the CS's own Hurl files plus the 46 base files).
  `make conformance` then runs `--suite cs --only csN` on the Hurl binary, and with all five
  applied the vendored `--suite all` run (which also requires every AsyncAPI type observed).
- Each measurement records two diffs in `evidence/change/csN.json` and
  `docs/CHANGE-SCENARIOS.md`:
  - `branch`: `git diff --numstat main...change/csN` without tracking files. This is the real
    cost of applying the scenario today.
  - `preLanded`: the files where the behaviour lives in the base (deciders, events, read model,
    adapters), found by searching for the scenario's contract names. This is an estimate, not
    a diff, and is labelled as such.
- `testsBroken` is the number of existing tests that failed once the scenario was applied
  (measured: 0 per branch, `make ci`).

## Consequences
- The measured numbers do not compare to katas that implemented a CS after the base: they show
  the cost of turning a pre-built behaviour on, plus a size estimate of that behaviour.
- The behaviour was never off. Before this ADR, `/meta` under-reported the applied scenarios.
- Alternative rejected: delete the CS code from main and re-add it per branch. It rewrites
  working, reviewed code only to produce a diff, and risks breaking the seed (`judgeType`).
- Alternative rejected: feature flags per CS. They add a runtime switch the contract does not
  ask for, only to fake an "off" state.
