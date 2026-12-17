# Docker phase (2026-12-17)

Miguel authorized Docker for the development laptop on 2026-12-17. Before that `make docker-phase`
exited 1 by design; it now runs `scripts/docker-phase.mjs` (the `AUTHORIZED` constant records the
authorization). Run on Windows 11, Docker Desktop (engine 29.10.2, WSL2), Node 26.15.1, with
other projects' stacks running at the same time. Figures are from this run only.

```sh
node scripts/compose-secrets.mjs          # random passwords in deploy/secrets/ (git-ignored, never printed)
make docker-phase                         # D1 + acceptance suite on the stack + D2 checks, then teardown
make docker-phase ARGS="--load --volume"  # + D3 judging-rush and D4 1 M events on PostgreSQL
make e8-integration                       # Redpanda + Redis (ADR-0021), its own compose project l18-e8
```

## Images (official, tag and digest)

| Use | Image |
|---|---|
| Event store (D1, D2, D4) | `postgres:17.12-trixie@sha256:2c8b5bd9fc09bfde001dd6a6f7cd19294a20be098d555b64c945a1de8a233a49` |
| Server base (Dockerfile, both stages) | `node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818` |
| Mail (D2) | `axllent/mailpit:v1.35.1@sha256:1f1a10999bb1ff72519f4d2693b1e08d878dd90f3beeb6abb5ecf1889f960721` |
| Traces (D2) | `jaegertracing/jaeger:2.11.0@sha256:b585df1b6299bbbd16bf7c679da30389349736e4b6bc8f4f500142a75bf26ca8` |
| Kafka API (E8) | `docker.redpanda.com/redpandadata/redpanda:v25.1.9@sha256:8f7e9e4c1422baaa1a5e2a6c6c668cfe05442cb3cb476542c7dff61725e6fe31` (Redpanda's own registry) |
| Cache (E8) | `redis:8.0.3-alpine@sha256:25c0ae32c6c2301798579f5944af53729766a18eff5660bbef196fc2e6214a9c` |

Load (D3) uses the spec-pinned k6 **v2.3.0** binary, downloaded and SHA-256-checked by the vendored
spec's installer (`contract/katajam-spec/scripts/lib/tools.ts`), run on the host so test mode
sees a loopback `Host`.

## Stack

`compose.yaml` (project `l18-dp`, ports on 127.0.0.1 only):

| Service | Role | Port | `mem_limit` |
|---|---|---|---|
| `postgres` | PostgreSQL 17; owner `l18`; databases `l18`, `l18_test`, `l18_unit` (`deploy/postgres/init.sql`) | 21840 (test overlay only) | 1 GB |
| `migrate` | one-shot `apps/server/migrate.ts` as the owner: schema, app role `l18_app`, grants | — | 256 MB |
| `server` | production mode, `STORE=postgres` as `l18_app`, SMTP to Mailpit, OTLP to Jaeger | 21850 | 1 GB |
| `mailpit` | SMTP sink + UI | 21851 | 128 MB |
| `jaeger` | OTLP/HTTP collector + UI | 21852 | 512 MB |

`compose.test.yaml` adds `migrate-test` and `server-test` (test mode on database `l18_test`,
port 21853, 2 GB). Test mode in a container needs the explicit opt-in `KATAJAM_BIND_ANY=true`
(`bindHost`, unit-tested); the port stays on 127.0.0.1 and test mode still refuses any `Host`
other than `127.0.0.1`/`localhost`. Only the test database grants the app role `TRUNCATE` and
`UPDATE` on the sequence, for `/__test__/reset` (`KATA_PG_ALLOW_TRUNCATE=true`).

Server image: `l18-dp-server:local`, 434 MB (Node runs the TypeScript sources by type stripping;
production dependencies only), cold build 42 s, runs as `node`, read-only root filesystem.

## D1: event store on PostgreSQL 17

`adapters/pg/postgres.ts` wires the existing Kysely `PgEventStore` to `pg` 8.23.1. The app role
has `SELECT, INSERT` on `events` (plus the sequence) and nothing else; the insert-only trigger
stays as the second guard.

`KATA_PG_TEST_URL=postgres://l18@127.0.0.1:21840/l18_unit KATA_PG_TEST_PASSWORD_FILE=deploy/secrets/pg_owner.password node node_modules/vitest/vitest.mjs run --no-file-parallelism packages/eventstore/test/event-store.contract.test.ts test/postgres/postgres.test.ts`:
**31/31 passed**: the 9-case EventStore contract on PostgreSQL through the app role (including 50
concurrent appends at one version: exactly one wins), and `test/postgres`: the app role gets
`42501 insufficient_privilege` on `UPDATE`, `DELETE` and `TRUNCATE` of `events`, the owner gets the
trigger's `P0001`; the test-mode grant allows the reset; a server on `STORE=postgres` keeps its log
across a restart.

Read models stay in process memory (ADR-0015) and are rebuilt from the PostgreSQL log at boot; one
server process is the only writer of a database (commands are serialized in process, so global
positions commit in order).

Acceptance suite against the stack (test mode on 21853, production mode on 21850, both on
PostgreSQL): `node scripts/conformance.ts --suite all --target http://127.0.0.1:21853 --prod-target http://127.0.0.1:21850`:
**59/59 scenarios + prod-mode check passed**, 476 CloudEvents valid, 14/14 event types observed,
1 webhook signature verified (reports in `reports/cqrs-es-target/`).

## D2: compose stack

`docker compose -f compose.yaml -f compose.test.yaml up -d --build --wait`: all services healthy
(both migrations exit 0). After the acceptance run, Mailpit held **128** messages (phase changes and
published results, `adapters/notifications/smtp.ts`) and Jaeger listed both services with **880**
traces of the test server (one SERVER span per request, `adapters/telemetry/otlp.ts`, OTLP/HTTP
JSON; an incoming `traceparent` is joined).

## E8 re-run with pinned digests

`make e8-integration`: **2/2 passed** (42.4 s), compose project `l18-e8` torn down with volumes.

## D3 and D4: blocked (E120)

At 13:33 drive C: reached 0 bytes free and Docker Desktop's engine stopped during a 5-VU smoke of
`scripts/docker-load.ts`; nothing was measured. The runners are in place:

- D3: `scripts/docker-load.ts` resets and seeds the test server, sets the clock to judging, runs the
  spec's `judging-rush` (200 VU, 5 min) and a leaderboard_live lag probe, and samples `docker stats`.
- D4: `scripts/volume.ts --store postgres` bulk-loads the replicated 1 M-event log into PostgreSQL
  (owner, `unnest` batches) and measures rebuild, full boot and the snapshot effect through the app
  role. Boot from a persisted snapshot is not implemented: `Temporal.Instant` cannot be cloned by
  `v8.serialize`/`structuredClone`, so the write index and the six projections need a codec
  (ADR-0020); proposed as follow-up task D6.
