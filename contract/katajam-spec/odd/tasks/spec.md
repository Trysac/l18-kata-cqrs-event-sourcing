# KataJam spec v1 (E0)

Objective: ship the shared R2 contract, acceptance suite, change scenarios, seed, load profiles, metrics schema and comparison site, verified against a reference oracle.
Branch: `main`
Delivery: work-unit commits on short branches merged to main with --no-ff after `make ci` (protocol §2.1)
Runner: `make ci`

## Specs
- S1 Domain KataJam with bounded contexts Jams, Teams, Submissions, Evaluation, Results, Notifications and invariants I1-I10 exactly as in R2-comun §3.2 (source: `01-planificacion/27b-portafolio-fichas/R2-comun.md`).
- S2 `openapi/katajam.openapi.yaml`: OpenAPI 3.1 under `/api/v1` with every endpoint of R2-comun §4.1; errors RFC 9457 `problem+json`; opaque cursor pagination `{data, nextCursor}` like R1; `Idempotency-Key` on every effectful operation (I10); lint clean.
- S3 `asyncapi/katajam.asyncapi.yaml`: AsyncAPI 3.0 over CloudEvents 1.0, `type: dev.katajam.<context>.<Event>.v1`, `subject` = aggregate id, `traceparent` extension; every event of §3.1.
- S4 `graphql/katajam.graphql`: read SDL plus voting mutations (adapter used by L13).
- S5 `schemas/*.schema.json`: JSON Schema 2020-12 for entities and events, referenced by OpenAPI and AsyncAPI.
- S6 `conformance/hurl/*.hurl`: 46 black-box scenarios in R1 format (`hurl --test --jobs 1`), driven by `BASE_URL`; test mode `POST /__test__/reset` and `POST /__test__/clock`; without `KATAJAM_TEST_MODE` they return `404`.
- S7 `change-scenarios/CS1..CS5/`: `issue.md` + acceptance criteria + own `.hurl` for: "CS1 Nuevo criterio 'Uso de IA' con peso configurable por jam", "CS2 El peso del jurado depende del tipo de jurado (invitado 3, staff 2)", "CS3 Nuevo canal de notificación: webhook firmado HMAC", "CS4 Prórroga de plazo que desplaza fases siguientes, respetando zona horaria", "CS5 Borrado de participante (I9)".
- S8 `seed/`: deterministic TypeScript generator (`@faker-js/faker`, seed `2027`) + versioned NDJSON snapshot: 3 jams (running, judging, results), 400 participants (`@example.test`), 120 teams, 110 submissions (12 late, 9 with AI declared under a forbidden policy), 3,000 ratings (40 self-vote attempts that must fail); SVG covers from the title hash.
- S9 `load/k6/`: profile `judging-rush` (200 VU, 5 min, 70 % votes, 30 % leaderboard), same output format as R1.
- S10 `metrics/kata-metrics.v1.schema.json` (extends the r1-bench.v1 groups unchanged with structure and change groups) and `r2-impl.v1` schema for `katajam.impl.yaml`.
- S11 `site/`: navigable spec + comparison panel with filters and charts, methodology and limitations; deploy to Cloudflare Pages (wave 2 rule 4).
- S12 Portfolio protocol v2: devlog from minute one, `make ci` local gate with pre-push hook, no Docker, seguimiento-v2, `portfolio.yaml`, metadata gate, three independent reviews, `v1.0.0` + `spec-v1.0.0`, repo public at §9.

## Tasks
| ID | Task | Specs | Route | Status | Commit |
|---|---|---|---|---|---|
| T1 | Bootstrap: tracking, devlog, tooling, pre-push hook | S12 | inline | done | c707e16 |
| T2 | Domain specification document (rules, formulas, phases) | S1 | inline | done | 045d90d |
| T3 | OpenAPI 3.1 contract and problem catalog | S2, S5 | inline | done | 045d90d |
| T4 | JSON Schemas for entities and events | S5 | inline | done | 045d90d |
| T5 | AsyncAPI 3.0 over CloudEvents | S3, S5 | inline | done | 045d90d |
| T6 | GraphQL SDL | S4 | inline | done | 045d90d |
| T7 | Reference oracle (in-memory, test mode) | S1, S2, S6 | inline | done (in-memory oracle, 8 seeded faults) | ffda954 |
| T8 | 46 Hurl acceptance scenarios | S6 | inline | done (46 scenarios green on the oracle) | ffda954 |
| T9 | Change scenarios CS1-CS5 | S7 | inline | done (13 scenarios green on the oracle) | 04d42f4 |
| T10 | Seed generator, snapshot, API loader, fingerprint | S8 | inline | done (3,655 records; API load 6,694 requests, fingerprint exact) | |
| T11 | k6 load profiles | S9 | inline | done (smoke 5 VU: 1,580 rps, p95 6.6 ms, 0 errors) | |
| T12 | kata-metrics.v1 and r2-impl.v1 schemas | S10 | inline | done (schemas + oracle metrics + impl example) | |
| T13 | Contract validation and response conformance in make ci | S2-S5 | inline | done (make ci green, 97 tests, suite mutation 100 %) | |
| T14 | Conformance container image (Dockerfile) | S6 | inline | done (Dockerfile written; build and publish in docker-phase D1-D2) | |
| T15 | Static site and comparison panel | S11 | inline | done (16 pages, Lighthouse 100, axe 0 violations) | |
| T16 | README EN/ES, ADRs, architecture, runbook, deploy, handoff | S12 | inline | done (README EN/ES, 8 ADRs, C4, runbook, deploy, handoff) | |
| T17 | Devlog report generator | S12 | inline | done (report + 3 SVG charts) | |
| T18 | Three independent reviews | S12 | delegated | done (3 reviews, 47 findings resolved or justified; e-mail decision to Miguel) |  |
| T19 | Release v1.0.0 and make the repo public | S12 | inline | done (tags v1.0.0 and spec-v1.0.0; going public is needs-miguel, see Waiting on Miguel) |  |

## Log
- L1 (2026-11-20, Miguel, verbatim): "Eres el ingeniero principal de R2-spec · r2-katajam-spec (spec, contratos, Hurl y escenarios CS1–CS5). Lee completos, en este orden: <planning-repo>\02-prompts\arranque-2026-11\00-protocolo-comun.md, <planning-repo>\02-prompts\arranque-2026-11\40-ola2-maestra.md y <planning-repo>\01-planificacion\27b-portafolio-fichas\R2-comun.md (la sección de la spec describe el repo; no hay ficha de pieza). Precedencia: protocolo > instrucción de la ola 2 > ficha común. Autonomía total, sin Docker, devlog desde el primer minuto; lo que necesite a Miguel va a needs-miguel y sigues. Empieza ahora creando el repositorio indicado y no te detengas hasta el §9 del protocolo."
- L2 (2026-11-20): repo created private with 12 topics; port block 29200-29299 (wave 2 rule 6). Hurl and k6 are not installed on the machine; Hurl comes from the npm package `@orangeopensource/hurl` (project-local), k6 runs are recorded in docker-phase/needs-miguel if no project-local binary is possible.
- L3 (2026-11-20): contract, reference oracle, 46 base scenarios and CS1-CS5 (13 scenarios) are green against the oracle; the suite kills 8/8 seeded faults. Hurl npm installer replaced by a pinned, checksum-verified download (E001, E005). Lint uses TypeScript 6, type check TypeScript 7 (ADR-0006).
- L4 (2026-11-20): seed snapshot (faker seed 2027) loads through the API with the exact expected fingerprint; k6 judging-rush pinned to v2.3.0, smoke run only on this PC; kata-metrics.v1 and r2-impl.v1 published with the oracle as the measured example (no hand-typed numbers).
- L5 (2026-11-20): static site (16 pages) with the panel pre-rendered to avoid layout shift; Lighthouse 100 in four categories on the measured pages, axe-core 0 violations in 32 checks; docs, ADRs, handoff checklist and devlog report written. Lint now also covers the browser script.
- L6 (2026-11-20): three independent reviews (docs/reviews/). Fixed: spec rules made explicit (events, reads, orderings, idempotency, clock, former members, pseudonyms), per-file event validation with HMAC recomputation, explicit prod-mode, 12 seeded faults, Schemathesis in the gate, race probe, kata-metrics.v1 aligned with r1-bench.v1 (ADR-0010), I8 defined black-box (ADR-0009), security hardening. Open for Miguel: personal e-mail in commit history before going public.
- L7 (2026-11-20): closure per protocol section 9: make ci green (97 tests, 12/12 faults, Schemathesis 0 failures), devlog complete (S001, F1), report regenerated, tags v1.0.0 and spec-v1.0.0. Repository kept private pending the e-mail decision.
