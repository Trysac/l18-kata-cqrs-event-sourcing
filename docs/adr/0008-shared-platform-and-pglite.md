# ADR-0008: Reuse the L13 technical platform and run on PGlite

- Status: accepted
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Decision
Reuse `packages/shared` from L13 (Fastify chassis, problem responses, tokens, time, webhook
signature, Kysely PGlite dialect) so the measured variable against L13 is the architecture only.
PGlite (PostgreSQL in WASM) is the local database (no Docker, protocol §3.0); PostgreSQL 17 runs
in the Docker phase (`odd/tasks/docker-phase.md`). TypeScript is type-checked with TypeScript 7
(sheet says 5; same language, faster checker, already used in L13): revisable-por-miguel.
