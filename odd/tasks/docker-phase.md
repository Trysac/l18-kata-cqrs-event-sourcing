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
| D3 | judging-rush load: command p95 < 100 ms, leaderboard_live lag p95 < 500 ms | S1, S2 | user | done 2026-12-17, measured on the final image a12ce0a: lag p95 15.7 ms (met), vote p95 2.42 s (NOT met; needs ADR-0023), 166.5 req/s, 0 errors, acceptance 59/59 on the same image. Earlier: blocked 13:34 by E120 (C: full while six parallel agents built images without pruning; Docker engine DB corrupted; Miguel approved wiping Docker data; disk rule per BRIEF addenda 14:15, 14:30); E123 fixed | |
| D4 | 1 M-event volume run on PostgreSQL: rebuild time, snapshot effect, and boot from a persisted snapshot plus the tail < 5 s (ADR-0020, debt from T14/T15) | S1, S2 | user | partial 2026-12-17, final image a12ce0a: boot replay 20.2 s (was 52.3 s; target 5 s NOT met), rebuild 15.0 s, snapshot 127 -> 5.8 ms equal (E122 fixed); persisted-snapshot boot not built: measured too slow (ADR-0024 needs-miguel). Earlier blocked by the 13:34 disk incident (E120: C: full while six parallel agents built images without pruning; Docker engine DB corrupted; Miguel approved wiping Docker data; disk rule per BRIEF addenda 14:15, 14:30) | |
| D5 | Durable dispatcher cursor (at-least-once across restarts, ADR-0012) | S1 | user | done (Redis `RedisCursor`, ADR-0021); proven on real Redpanda + Redis by `make e8-integration` 2026-12-14 | |
| D6 | Persisted snapshot of the write index and the six projections (codec for Temporal.Instant), boot = snapshot + tail < 5 s on 1 M events (ADR-0020) | S1, S2 | user | needs-miguel 2026-12-17: measured first (scripts/snapshot-probe.ts): a v8 snapshot of the write index (250 MB, 3.8 s to deserialize) and the feed (342 MB, 3.5 s) already exceeds 5 s, so the ADR-0020 snapshot cannot meet its target; options in ADR-0024 (persisted read side revisits ADR-0015/0020). Done inside the ADRs: boot reads the log once (was twice) | |
| D7 | Judging-rush targets on PostgreSQL: queries off the serial command lane (read model at its checkpoint), fewer round-trips per command; rerun D3 (vote p95 < 100 ms, lag p95 < 500 ms) | S1, S2 | user | wave 2 (2026-12-21, green light from Miguel): ADR-0023 accepted and implemented (ballots share a fair read-write lane, appends group-committed through `EventStore.appendEach`; head queries collapsed, E126). Host 200 VU 60 s: 85.5 -> 4 119-4 669 req/s, vote p95 7.0 s -> 61-92 ms (`evidence/wave2/`); container D3 rerun on the final image recorded in docs/docker-phase.md. Earlier, partial 2026-12-17: profiled first (evidence/profile); ADR-0022 done (reads off the lane, one-statement append): D3 lag 2.55 s -> 15.7 ms, leaderboard p95 1.62 s -> 20.7 ms, 98.9 -> 166.5 req/s; vote p95 3.10 -> 2.42 s, target needs ADR-0023 (amends ADR-0009) -> needs-miguel | |
