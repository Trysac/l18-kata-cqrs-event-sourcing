# ADR-0011: Interim in-process Hurl subset runner until the hurl binary is authorized

- Status: closed 2026-12-01 (Miguel authorized the download; the hurl binary is the release runner)
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Context
The vendored acceptance suite runs with Hurl 8.1.0 (`contract/katajam-spec/scripts/conformance.ts`).
Hurl is not installed here, and downloading it (`node contract/katajam-spec/scripts/install-tools.ts`,
SHA-pinned) is a download that needs Miguel's authorization. Without a runner no slice past the
domain can show conformance evidence.

## Decision
- `scripts/lib/hurl-lite.ts` interprets the subset the suite uses: requests, headers, JSON and
  fenced bodies, `[Options] retry`, `[QueryStringParams]`, `[Captures]`, `[Asserts]` with jsonpath,
  header and body queries and the predicates the files use. Unsupported syntax throws, never passes.
- `scripts/conformance-lite.ts` repeats the vendored runner's checks (CloudEvents schema, unique
  ids, per-subject order, CS3 HMAC, all AsyncAPI types, prod-mode files on a second instance).
- The runner is trusted only because it is proven on the oracle: 59/59 files plus prod-mode pass on
  the clean oracle, and each of the 12 `KNOWN_FAULTS` makes the run fail.
- Evidence produced with it is labelled `hurl-lite`; the official run with the hurl binary stays a
  needs-miguel task (odd/tasks/l18.md T13).

## Consequences
- Conformance becomes testable today; the remaining risk is a Hurl semantic the subset reads
  differently, bounded by the oracle and fault checks.
- When Hurl is authorized, `make conformance` with the binary replaces this as the release evidence.

## Closure (2026-12-01)
Miguel authorized the download (relayed by the gestor). Hurl 8.1.0 was in fact already installed
in `contract/katajam-spec/.tools/hurl/` by `make setup` during the scaffold, before that
authorization (devlog E110), and `make ci` conformance has run on it since. With CS1-CS5 applied,
`node scripts/conformance.ts --suite all` passes on the binary: 59 scenarios plus prod-mode, 14/14
event types. hurl-lite stays as the in-process runner of the vitest suites only.
