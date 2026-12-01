# ADR-0010: kata-metrics.v1 reuses the r1-bench.v1 groups verbatim

- Status: accepted (supersedes the field names of the first kata-metrics.v1 draft)
- Date: 2026-11-20
- Deciders: R2-spec principal engineer (agent) · `revisable-por-miguel`

## Context and problem statement

The family sheet (§7) requires `kata-metrics.v1` to include the r1-bench.v1 groups **unchanged**
so the Hub can show "cost of changing language" (R1) and "cost of changing architecture" (R2) in
one table. The first draft renamed fields (`imageSizeMb` vs `imageMiB`, `execution` vs `runtime`).
The architecture review caught it; r1-bench.v1 was already published locally by the R1 session
(`Trysac/r1-aforo-spec`, commit 2b7c949).

## Decision

- `metrics/r1-bench.v1.schema.json` and `metrics/factory-run.v1.schema.json` are **vendored
  byte-for-byte** copies (their `$id`s are the R1 GitHub URLs, so references resolve offline).
- `kata-metrics.v1` references `r1-bench.v1#/properties/conformance|runtime|artifact|code|web`
  and `factory-run.v1` directly. R2-only measurements live in the `r2` group (R2 conformance
  details, load profile, size, structure, quality, change scenarios, cost).
- Unmeasured values are omitted (R1 types are not nullable) and listed in `pending`.
- R1's `raceInvariantsExact` is measured in R2 by the race probe of `make load-smoke`
  (50 concurrent votes of the same pair leave exactly one rating).
- `conformance.schemathesisFailures` (required by R1) is produced by `make schemathesis`.

## Consequences

- Good: the Hub can join both families on identical field names; R1 stays the owner.
- Bad: when R1 changes r1-bench.v1, the vendored copy must be refreshed; `make ci` validates the
  oracle's metrics, so a breaking change shows up immediately.

## Validation

`node scripts/validate-contracts.ts` validates `metrics/examples/reference-oracle.kata-metrics.json`.
