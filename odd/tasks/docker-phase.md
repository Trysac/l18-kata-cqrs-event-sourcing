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
| D3 | judging-rush load: command p95 < 100 ms, leaderboard_live lag p95 < 500 ms | S1, S2 | user | in-progress (`scripts/docker-load.ts`) | |
| D4 | 1 M-event volume run on PostgreSQL: rebuild time, snapshot effect, and boot from a persisted snapshot plus the tail < 5 s (ADR-0020, debt from T14/T15) | S1, S2 | user | in-progress (`scripts/volume.ts --store postgres`) | |
| D5 | Durable dispatcher cursor (at-least-once across restarts, ADR-0012) | S1 | user | done (Redis `RedisCursor`, ADR-0021); proven on real Redpanda + Redis by `make e8-integration` 2026-12-14 | |
