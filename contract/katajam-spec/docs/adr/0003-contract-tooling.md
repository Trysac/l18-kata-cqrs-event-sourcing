# ADR-0003: Contract tooling with standard open-source validators

- Status: accepted
- Date: 2026-11-20
- Deciders: R2-spec principal engineer (agent) · `revisable-por-miguel`

## Context and problem statement

The family sheet names factory utilities (`u149-openapi-style-lint`, `u057-openapi-diff`,
`u050-schema-compat`, `u345-cloudevents-envelope`, `u059-contract-tests-gen`, `u346`…). They are
not published as packages that this repo can consume today (see the platform state notes), and
a public spec repo must be verifiable by anyone with `pnpm install`.

## Decision drivers

- Reproducible by any reader, offline after install, inside `make ci` (< 10 min).
- Equivalent coverage to the named utilities.

## Considered options

1. Wait for the factory utilities.
2. Standard tools now, utilities later as drop-in replacements.

## Decision

Option 2:

| Need (sheet) | Tool used |
|---|---|
| OpenAPI style lint (u149) | Redocly CLI 2.x, ruleset `recommended-strict` (`redocly.yaml`) |
| AsyncAPI validity | `@asyncapi/parser` 3.x |
| JSON Schema 2020-12 | Ajv 8 (`Ajv2020`, strict mode) + `ajv-formats` |
| GraphQL SDL | `graphql` 16 `buildSchema` |
| CloudEvents envelope (u345) | `schemas/events.schema.json` (envelope + data per type) validated on every event the oracle emits |
| Contract tests (u059, Schemathesis) | `test/http-contract.test.ts`: every OpenAPI operation exercised, status, media type and schema checked |

Schemathesis 4.33.4 also runs in `make ci` (`make schemathesis`, through `uvx`, nothing installed
globally) against the oracle with an organizer token: about 1,800 generated cases, 0 failures. Its
first authenticated run found 11 undocumented status codes (415 on body operations, 400 on
`DELETE`), now in the contract (devlog E012). Katas run the same script with `TARGET=`.

## Consequences

- Good: zero private dependencies; the repo can be public.
- Bad: when the utilities ship, the katas may report slightly different lint findings; an
  OpenAPI diff gate (u057) is still pending and tracked in `docs/roadmap.md`.

## Validation

`node scripts/validate-contracts.ts` prints one line per check; any error fails `make ci`.
