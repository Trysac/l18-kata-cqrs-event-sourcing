# ADR-0007: Domain ambiguities of the family sheet, resolved

- Status: accepted
- Date: 2026-11-20
- Deciders: R2-spec principal engineer (agent) · `revisable-por-miguel`

## Context and problem statement

R2-comun §3 gives the invariants I1-I10 and the change scenarios in one line each. A black-box
suite needs exact answers. Every choice below favours (a) testability through HTTP only and
(b) backward compatibility of every change scenario with the base suite.

## Decisions

| Question | Decision | Why |
|---|---|---|
| When do scheduled phases move? | `registration → running` at `startsAt`; `running → submissions_closed` once the clock is past `deadline + grace`; `judging → results` at `judgingEndsAt`. Others are manual. Lazy evaluation allowed. | Makes I1 testable with the injected clock; the last instant of grace still accepts work (I4) |
| Who sees the hidden theme? | The owner always; everyone else from `running` | "Toda lectura pública" excludes the owner |
| Token expiry vs. injected clock | `exp` uses the wall clock | Moving the domain clock days ahead must not invalidate tokens |
| Score formula details (I7) | `v` = sum of rater weights, `C` = mean of `R` over ranked submissions, 4-decimal rounding half away from zero, ties `< 1e-9` | Deterministic numbers in Hurl; see `docs/spec/worked-example.md` |
| Base criteria vs. CS1 | Base criteria are free keys; CS1 adds the reserved `ai-usage`, rated only when AI was declared | CS1 must change the model, not only a config value |
| Base judge weight vs. CS2 | Base `judgeWeight` = staff weight; CS2 adds `judgeType` and `judgeWeights` (guest 3) | Base scenarios keep passing after CS2 |
| CS3 verification without a receiver | Test mode captures deliveries (`/__test__/webhook-deliveries`); HMAC math checked by a published test vector | Hurl cannot compute HMAC; no external receiver in the suite |
| CS4 time zone semantics | `days` keep the local wall-clock time (DST aware), `hours`/`minutes` are exact; later instants shift by the same rule | "Respetando zona horaria" is only meaningful across a DST change |
| CS5 scope | Self-deletion only; pseudonym `deleted-<8 hex>`; ratings kept with `raterId: null`; published results untouched | GDPR erasure without breaking I8 |
| Events observable black-box | Test mode exposes `/__test__/events` | Lets the same suite validate AsyncAPI conformance of any kata |
| Invitations (§3.1 "invitaciones") | Out of v1: the captain adds members directly | No e-mail in a local, Docker-free suite |
| Suite size | 46 base scenarios exactly, plus 1 prod-mode file and 13 CS files | Matches the sheet; the prod-mode file needs a second, non-test target |

## Consequences

- Good: every rule has one interpretation and at least one scenario.
- Bad: katas that preferred another reading must follow this one; changes go through a spec
  minor version.

## Validation

`test/suite-integrity.test.ts` (every invariant referenced), `make conformance`.
