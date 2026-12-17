# Docker phase

Objective: run every task that needs containers once Miguel authorizes Docker for this project.
Authorized: Miguel, 2026-12-17, development laptop (`scripts/docker-phase.mjs` AUTHORIZED; evidence and figures in `docs/docker-phase.md`).
Branch: `main`
Delivery: commits on `main` (factory rule 2026-12-17: no PR), evidence in `docs/docker-phase.md` and `evidence/2026-12-17/`
Runner: `make docker-phase`

## Specs
- S1 Protocol §3.0: no Docker until Miguel authorizes it; every container task is listed here with its RAM estimate.
- S2 L18 sheet §9: `docker compose up` with server, postgres, mailpit, jaeger (≈ 650 MB, estimated).

## Tasks
| ID | Task | Specs | Route | Status | Commit |
|---|---|---|---|---|---|
| D1 | Event store and read models on PostgreSQL 17; acceptance suite against it; app role without UPDATE/DELETE on events | S1, S2 | user | done 2026-12-17: contract 31/31 on PostgreSQL 17.12 (app role 42501 on UPDATE/DELETE/TRUNCATE, trigger P0001 for the owner); acceptance 59/59 + prod-mode on the stack. Read models stay in memory (ADR-0015), rebuilt from the PostgreSQL log | |
| D2 | Compose stack server + postgres + mailpit + jaeger | S1, S2 | user | done 2026-12-17: `compose.yaml` (+ `compose.test.yaml`), all healthy; 128 mails in Mailpit, 880 traces in Jaeger after the acceptance run | |
| D3 | judging-rush load: command p95 < 100 ms, leaderboard_live lag p95 < 500 ms | S1, S2 | user | blocked 2026-12-17 13:33: C: reached 0 bytes free and Docker Desktop's engine stopped during the 5-VU smoke of `scripts/docker-load.ts` (devlog E120); runner ready (`make docker-phase ARGS=--load`), not measured | |
| D4 | 1 M-event volume run on PostgreSQL: rebuild time, snapshot effect, and boot from a persisted snapshot plus the tail < 5 s (ADR-0020, debt from T14/T15) | S1, S2 | user | blocked 2026-12-17: same disk/engine outage (E120); the bulk load would grow the Docker disk by ~1 GB with ~5 GB free on C:. Runner ready (`make docker-phase ARGS=--volume`). Boot from a persisted snapshot is not implemented: Temporal.Instant values cannot be cloned by v8.serialize/structuredClone, so the write index and six projections need a codec (ADR-0020, > 2 RED/GREEN cycles); proposed follow-up task D6 | |
| D5 | Durable dispatcher cursor (at-least-once across restarts, ADR-0012) | S1 | user | done (Redis `RedisCursor`, ADR-0021); proven on real Redpanda + Redis by `make e8-integration` 2026-12-14 | |
