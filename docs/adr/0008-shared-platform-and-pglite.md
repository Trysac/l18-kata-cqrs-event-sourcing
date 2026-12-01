# ADR-0008: Reuse the L13 technical platform and run on PGlite

- Status: accepted · confirmed (revisado por agente por delegación de Miguel 2026-12-01)
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Decision
Reuse `packages/shared` from L13 (Fastify chassis, problem responses, tokens, time, webhook
signature, Kysely PGlite dialect) so the measured variable against L13 is the architecture only.
PGlite (PostgreSQL in WASM) is the local database (no Docker, protocol §3.0); PostgreSQL 17 runs
in the Docker phase (`odd/tasks/docker-phase.md`). TypeScript is type-checked with TypeScript 7
(sheet says 5; same language, faster checker, already used in L13): revisable-por-miguel.

## Review (2026-12-01)
Verdict: **confirm**, revisado por agente por delegación de Miguel 2026-12-01. A fresh-context reviewer read only SPEC, the ADRs and the code.
Notes:
- `package.json` still keeps `typescript` ^6.0.3 as a dev dependency (editor and typescript-eslint); every type check runs the TypeScript 7 binary (`node_modules/typescript7`).
