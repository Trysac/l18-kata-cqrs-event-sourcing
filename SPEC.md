# SPEC — L18 Kata CQRS + event sourcing

Status: phase 1 approved by ADR (autonomous protocol §1). Contract: `r2-katajam-spec` tag `spec-v1.0.0`
(commit `63b4433`), vendored read-only at `contract/katajam-spec` (OpenAPI, AsyncAPI, schemas, 46 Hurl
scenarios, CS1-CS5, seed, reference oracle). Sources: L18 sheet, R2-comun, protocol v2.

## 1. Goal
KataJam with an **event-sourced write side** and **CQRS projections** on the read side, green on the
common black-box suite (46 base scenarios + CS1-CS5) and measured against the L13 single model.

## 2. Scope (v1)
- Every operation of the common OpenAPI under `/api/v1`, ops endpoints and `/__test__/*` (test mode only).
- Extensions marked `x-kata-extension: true`: `GET /api/v1/jams/{slug}/leaderboard?asOf=<ISO-8601>`,
  `GET /api/v1/streams/{id}` (organizer), `GET /api/v1/projections` (state and lag).
- CLI: `pnpm kata es:rebuild <projection>`, `es:replay --to <position>`, `es:inspect <streamId>`.
- Replay viewer (static, < 1.5 MB): seed NDJSON + the same deciders, time slider over the leaderboard.
- CS1-CS5 on `change/csN` branches, measured (`kata-metrics.v1`), merged with `--no-ff`.
- Out of v1 (→ `odd/tasks/docker-phase.md`): PostgreSQL 17 runtime, Mailpit, Jaeger, judging-rush load,
  1 M-event volume run on Postgres, GitHub Pages publication (needs the repo public: needs-miguel).

## 3. Architecture
```
packages/domain       deciders: decide(command, state) → events, evolve(state, event) → state; pure TS
packages/eventstore   EventStore port, memory + SQL (Kysely) adapters, snapshots, subscription by position
packages/projections  six projections as pure reducers over (readModel, event) + runner with checkpoints
packages/application  command handlers (load → decide → append), queries over read models, permissions
packages/shared       technical platform reused from L13 (chassis, http problems, tokens, time, PGlite dialect)
adapters/{rest,pg,crypto,notifications}   apps/server   apps/replay-viewer   cli/ (second composition root)
```
- Dependency rules (`.dependency-cruiser.cjs`): domain imports only domain (no Node, so the viewer runs the
  same deciders); projections only domain; eventstore is generic; application through ports only.
- Commands never write read tables. Projections never call the domain to decide.

## 4. Event store
- Table `events(global_position bigserial PK, stream_id, stream_version, type, schema_version, data jsonb,
  metadata jsonb, recorded_at)`, `UNIQUE(stream_id, stream_version)`, insert-only (the app role has no
  UPDATE/DELETE; on PGlite a trigger raises).
- `append(streamId, expectedVersion, events)` → `ConcurrencyError` on version clash → `409 concurrent-modification`.
- Snapshots every 100 events per stream (configurable), disposable: deleting them loses nothing.
- `readAll(fromPosition)` and `subscribe` by global position; `metadata` carries `commandId` (random per
  command), `actor` and `traceparent`; `Idempotency-Key` is honoured by the chassis response cache
  (`apps/server/main.ts`), not by `commandId` (amended at T10 after the architecture review, A2).
- Streams: `jam-<id>`, `team-<id>`, `submission-<id>`, `ballot-<raterId>-<submissionId>`, `results-<jamId>`,
  plus `participant-<id>` (identity and CS5 erasure) and `webhook-<id>` (CS3).

## 5. Domain (R2-comun §3.2, invariants I1-I10)
- Deciders `Jam`, `Team`, `Submission`, `Ballot`, `ResultSheet` (+ `Participant`), rules ported from the
  reference oracle (`contract/katajam-spec/reference/src/domain.ts`) and checked against it.
- Bayesian score `(v·R + m·C)/(v + m)`, m = 5, judge weight 2, minimum 3 ratings; tie-break: more ratings,
  then earlier submission. The ranking does not depend on vote order (property test).
- Cross-stream rules (team membership, one rating per rater) are checked in the handler against the
  read side of the write model (stream lookups), never against eventual projections.

## 6. Projections and reads
- `jam_view`, `team_view`, `submission_list`, `leaderboard_live`, `leaderboard_final`, `audit_timeline`;
  one checkpoint each; held in process memory and rebuilt from zero at boot (ADR-0015, revisable).
- Runner applies events in global order. Every GET query waits (≤ 2 s) for the store head at call time,
  and `?minPosition=` for an explicit position, so a client sees its own writes within that bound
  (ADR-0012, amended 2026-12-01); headers `X-Consistency: eventual`, `X-Projection-Position`.
- `asOf`: bounded in-memory replay of the events recorded at or before the instant (ADR).
- Integration events (AsyncAPI) are translated from store events; the internal model never leaks.

## 7. Schema evolution and erasure
- Upcasting (CS1): `RatingCast` v1 → v2 with a pure, tested upcaster; frozen v1 corpus in
  `test/fixtures/` must still load.
- Crypto-shredding (CS5): personal fields (email, handle, display name) encrypted with AES-256-GCM and one
  key per participant (`participant_keys`, wrapped by a master key generated at boot, never in the repo).
  Deleting the key turns those fields into `[erased]` in every projection after rebuild; the erasure is
  audited with the u163 audit event schema. Exhaustive search proves no plaintext survives.

## 8. Persistence and runtime
- Local: PGlite (PostgreSQL 17 in WASM) through the L13 Kysely dialect; memory store for fast tests.
- PostgreSQL 17 in Docker is `docker-phase` (estimated stack ≈ 650 MB RAM).
- Ports 21800-21899 on 127.0.0.1: server test mode 21800, prod-mode check 21801, viewer preview 21820.

## 9. Quality gates
- Given-events / when-command / then-events tests per decider; fast-check properties (snapshot vs
  from-zero rebuild equal; vote order does not change `leaderboard_final`).
- 50 concurrent appends to one stream → exactly one per version wins, the rest conflict.
- Full rebuild of the seed equals the incremental projection byte for byte (golden snapshot).
- Coverage: domain/eventstore/projections ≥ 90 % lines, total ≥ 80 %. Decider mutation score ≥ 85 %.
- `make ci` = format, lint, TS7 types, dependency rules, unit, viewer build, conformance (46 + applied CS
  on 21800 and prod-mode on 21801), gitleaks, pnpm audit, osv-scanner, semgrep.

## 10. Security
- Common rules (R2-comun) plus: the app cannot modify or delete events; master key generated at boot and
  replaceable by a KMS (documented); `GET /streams/{id}` is organizer-only and never returns decrypted
  personal fields of other participants.

## 11. Targets (measured locally where possible; Postgres numbers in docker-phase)
- Rebuild of all projections from the seed (4,089 events, measured; first estimated at ≈ 6,500) < 5 s.
- `leaderboard_live` lag p95 < 500 ms; command p95 < 100 ms (judging-rush: docker-phase).
- Synthetic volume test: 1 M events, rebuild time and snapshot effect (memory/PGlite locally); the 5 s
  boot target applies to the durable store (ADR-0020, docker-phase D4).

## 12. Deliverables
README (EN) + README.es.md with ports table, L13 comparison and "When NOT to use event sourcing";
`docs/ARCHITECTURE.md`, `docs/CHANGE-SCENARIOS.md`, `docs/RUNBOOK.md`; ADRs ≥ 6; `katajam.impl.yaml`
(`architecture: cqrs-event-sourcing`, `consistency: eventual`); `kata-metrics.json`; devlog and
`docs/development-report.md`; three reviews in `docs/reviews/`; tag `v1.0.0`; `CHANGELOG.md`.

Status at v1.0.0 (2026-12-01): §9 gates green in `make ci` (coverage 94.35 %, decider mutation 92.32 %);
§12 delivered. Open: T16 viewer erasure, T17 review hardening (`odd/tasks/l18.md`).
