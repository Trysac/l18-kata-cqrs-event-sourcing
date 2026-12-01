# ADR-0006: Toolchain versions verified on 2026-11-20

- Status: accepted
- Date: 2026-11-20
- Deciders: R2-spec principal engineer (agent) · `revisable-por-miguel`

## Context and problem statement

The family sheet lists versions "to be verified" (TypeScript 5.x, Node 24 LTS, Vitest 3,
`@faker-js/faker` 9.x, k6 1.x). Wave 2 rule 8: use the latest stable version and record it.

## Decision

Versions resolved from the npm registry on 2026-11-20:

| Tool | Sheet | Used | Note |
|---|---|---|---|
| Node.js | 24 LTS | 26.13 (machine), `engines >= 24` | native TypeScript type stripping, `Temporal` available; scripts only use erasable syntax |
| TypeScript (type check) | 5.x | **7.0.2** | the native compiler; `tsc` via `node_modules/typescript7` |
| TypeScript (lint) | — | 6.0.3 | typescript-eslint 8.73 refuses TS 7; run side by side as Microsoft documents |
| pnpm | 10 | 10.34.9 | through `npx pnpm@10.34.9` (the machine's corepack is broken) |
| Vitest + coverage-v8 | 3 | 5.1 | |
| ESLint | — | 10 | flat config |
| `@faker-js/faker` | 9.x | 10.6 | seed 2027 |
| Ajv | — | 8.20 | JSON Schema 2020-12 |
| Redocly CLI | — | 2.x | ADR-0003 |
| `@asyncapi/parser` | — | 3.x | |
| Hurl | — | 8.1.0 | ADR-0005 |
| fast-check | — | 4.x | property tests of the scoring rules |
| k6 | 1.x | **2.3.0** | latest stable older than two weeks (2.4.0 was 8 days old); pinned download with SHA-256 like Hurl (ADR-0005) |

The family stack for **katas** (Fastify 5, Kysely, PostgreSQL 17, OpenTelemetry JS 2.x) is
not used here: this repo ships no kata. Katas record their own version ADR.

## Consequences

- Good: current versions; the katas inherit a verified list.
- Bad: two TypeScript versions installed until typescript-eslint supports 7.x
  (tracked in `docs/roadmap.md`).

## Validation

`pnpm-lock.yaml`; `make ci` runs lint (TS 6) and type check (TS 7).
