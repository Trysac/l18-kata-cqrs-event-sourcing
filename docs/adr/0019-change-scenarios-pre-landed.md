# ADR-0019: Change scenarios were built with the base; each change branch turns one on and measures it

- Status: accepted (deviates from the "change after base" measurement intent; the change figures are labelled non-comparable)
- Accepted (decision delegated by Miguel, 2026-12-22): kept as built. The ADR labels the change-group figures honestly as not comparable with L13's change-after-base measurements; deleting reviewed, tested code only to re-add it as a diff would manufacture a measurement and lose the review, which is worse.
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

## Review (2026-12-01)

Revisado por agente por delegación de Miguel 2026-12-01: cannot-confirm (decisión de portafolio: desviación del protocolo común de medición CS; rompe la comparación con L13).

Notes:
- The contract measures a CS applied after the base (`contract/katajam-spec/change-scenarios/README.md`; `docs/implementing-a-kata.md:67-71`; `docs/spec/metrics.md:38`). Pre-landing makes the branch cost a single-line flag flip (commits 577b69c, 3b70d98, 1941e5f, 89f7481 each show `1 1 kata.config.json`).
- No `change/cs*` ref exists (`git branch -a`); the command in docs/CHANGE-SCENARIOS.md no longer resolves. Numbers trace only to merge commits (a166938, f04f7d0, 6a70682).
- preLanded is a name-grep count (`scripts/measure-change.ts:52-64`); testsBroken is a CLI argument (`scripts/measure-change.ts:74`).
- Confirmed: all five CS are on main (`kata.config.json`); conformance loop (`scripts/conformance.ts:71-77`).

Follow-ups: Miguel to choose between reverting to the contract protocol or labelling the change group non-comparable to L13; recompute the branch column from merge commits.
