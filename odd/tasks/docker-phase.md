# Docker phase

Objective: run every task that needs containers once Miguel authorizes Docker for this project.
Branch: `main`
Delivery: one branch `chore/docker-phase`, evidence in `evidence/YYYY-MM-DD/`
Runner: `make docker-phase`

## Specs
- S1 Protocol §3.0: no Docker until Miguel authorizes it; every container task is listed here with its RAM estimate.
- S2 L18 sheet §9: `docker compose up` with server, postgres, mailpit, jaeger (≈ 650 MB, estimated).

## Tasks
| ID | Task | Specs | Route | Status | Commit |
|---|---|---|---|---|---|
| D1 | Event store and read models on PostgreSQL 17; acceptance suite against it; app role without UPDATE/DELETE on events | S1, S2 | user | needs-miguel (autorizar Docker; RAM estimada: 0.5 GB) | |
| D2 | Compose stack server + postgres + mailpit + jaeger | S1, S2 | user | needs-miguel (autorizar Docker; RAM estimada: 0.65 GB) | |
| D3 | judging-rush load: command p95 < 100 ms, leaderboard_live lag p95 < 500 ms | S1, S2 | user | needs-miguel (autorizar Docker y una máquina tranquila; RAM estimada: 1 GB) | |
| D4 | 1 M-event volume run on PostgreSQL: rebuild time, snapshot effect, and boot from a persisted snapshot plus the tail < 5 s (ADR-0020, debt from T14/T15) | S1, S2 | user | needs-miguel (autorizar Docker; RAM estimada: 1 GB) | |
| D5 | Durable dispatcher cursor (at-least-once across restarts, ADR-0012) | S1 | user | done (Redis `RedisCursor`, ADR-0021); proven on real Redpanda + Redis by `make e8-integration` 2026-12-14 | |
