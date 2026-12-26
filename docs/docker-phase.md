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
| Event store (D1, D2, D4), since ADR-0025 the base of `deploy/postgres/Dockerfile` | `postgres:17.12-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325` |
| Server base (Dockerfile, both stages), since ADR-0025 | `node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33` |
| Before ADR-0025 (D1-D6 figures up to wave 2 were measured on these) | `postgres:17.12-trixie@sha256:2c8b5bd9fc09bfde001dd6a6f7cd19294a20be098d555b64c945a1de8a233a49`, `node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818` |
| Load in the server's network namespace (D3 amendment, run D only) | `grafana/k6:2.3.0@sha256:2dd4756ec6e14e62778916e1eb850108e4b499304c02df56760fa0bdb0fba0b8` |
| Vulnerability scans (wave 3) | `aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36` |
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

## Disk incident (E120)

At 13:34 drive C: filled up while six parallel agents built images without pruning; Docker's engine
DB was corrupted and Miguel approved wiping Docker data. The stack was rebuilt from scratch after
the wipe under the disk rule (BRIEF addenda 14:15 and 14:30): `df -h /c` before every build, pull or
heavy run (>= 20 GB free), prune as you go, remove built images at teardown. On the fresh data dir
the first `compose up` exposed E121 (postgres healthcheck over the socket passed during the init
phase); the healthcheck now probes TCP.

## D3: judging-rush load on the stack (measured, targets not met)

`node scripts/docker-load.ts --out reports/docker-phase/load.json` against server-test (test mode,
PostgreSQL 17 through the app role): reset, seed through the API (6 694 requests), clock at judging,
then the spec's `judging-rush` with k6 2.3.0 (200 VU, 5 min, 70 % votes / 30 % leaderboard reads) and
a leaderboard_live lag probe from minute 1. Same laptop as D4.

| measure | target | first run (before E123) | after E123 (`a69357f`) |
|---|---|---|---|
| throughput | | 28.1 req/s | 98.9 req/s |
| requests (5 min) / errors | | 8 661 / 0 % | 29 993 / 0 % |
| command (vote) p50 / p95 / p99 | p95 < 100 ms | 8.3 s / 12.5 s / 18.1 s | 2.41 s / 3.10 s / 3.36 s |
| leaderboard read p50 / p95 / p99 | | 4.3 s / 6.7 s / 10.5 s | 1.21 s / 1.62 s / 1.85 s |
| leaderboard_live lag p50 / p95 (n) | p95 < 500 ms | 4.9 s / 6.8 s (10) | 1.27 s / 2.55 s (29) |
| peak memory server-test / postgres | | 186 / 171 MiB | 322 / 171 MiB |

- The first run exposed E123: `ratingsOf` scanned every ballot per submission, so one live
  leaderboard read cost ~35-40 ms of CPU on any store (idle, in the container and on the host memory
  store). With a per-submission index an idle read takes ~3-4 ms, and a 5-VU smoke on the memory
  store went from vote p95 98 ms to 6 ms.
- After the fix the server is still saturated at 200 closed-loop VUs: ~99 req/s means ~10 ms of
  serialized work per request (inferred from throughput, not profiled). Every command and every
  query runs through one `serial(refreshAll)` lane that reads the log tail from PostgreSQL, and a
  query also waits for the projector to reach `headPosition()`. Meeting the targets needs queries off
  the command lane (serve the read model at its checkpoint) and fewer round-trips per command: a
  design change, proposed as follow-up D7. Not attempted here: the laptop is under the 20 GB disk
  floor and no new image builds are allowed.
- Smoke runs: `reports/docker-phase/load-smoke.json` (stack, 5 VU) and `load-smoke-memory.json`.

## D4: 1 M events on PostgreSQL 17 (partial)

`KATA_PG_TEST_URL=postgres://l18@127.0.0.1:21840/l18_unit node --max-old-space-size=8192
scripts/volume.ts --store postgres` (bulk load as the owner, everything else through the app role),
2026-12-17, AMD Ryzen 7 4800H, 16 vCPU, 31 GB, Node 26.15.1. Memory store on the same commit for
comparison:

| measure | PostgreSQL 17 | memory store |
|---|---|---|
| log | 1 001 805 events, 882 000 streams | same |
| bulk load (201 `unnest` batches) | 85.5 s | n/a |
| projection rebuild | 24.3 s (41 211 events/s) | 4.8 s |
| write-side boot replay (threshold 5 s) | 52.3 s (first run 40.6 s) | 11.1 s |
| snapshot effect, 10 000-event stream | full fold 152 ms, snapshot + tail 6.3 ms, equal | 73 ms, 0.8 ms, equal |
| heap after boot | 2 782 MB | |

- Boot replay on PostgreSQL is 10x over the ADR-0015 revisit threshold (5 s): reading the whole log
  through the app role dominates. Boot from a persisted snapshot of the write index and the six
  projections is what ADR-0020 asks for, and it is not implemented: `Temporal.Instant` values cannot
  be cloned by `v8.serialize`/`structuredClone`, so that state needs a codec. That is a design task
  (more than two RED/GREEN cycles), proposed as follow-up D6; D4's "boot from a persisted snapshot
  plus the tail < 5 s" stays open.
- The first Postgres run reported the snapshot as not equal: the check compared `JSON.stringify`
  output and the `jsonb` column returns keys reordered (E122). It now compares structurally, with a
  regression test.
- The rebuild digest is not comparable across runs: the seed is loaded through a test-mode server
  that mints random ids.
- The 1 M rows were truncated after the run to give the disk back.

## Final image (`a12ce0a`: E123, ADR-0022, single boot read) — 2026-12-17

Built once at 69 GB free (vhdx 12.1 GB), after the go; every timed run held the machine-wide
conformance lock; context files in `evidence/docker-phase/`.

| run | result | target |
|---|---|---|
| acceptance on the stack | 59/59 + prod-mode, 476 CloudEvents valid, 14/14 types, 1 webhook signature | 59/59 |
| D3 throughput / errors | 166.5 req/s (98.9 before ADR-0022) / 0 % | |
| D3 vote p50 / p95 / p99 | 1.67 s / 2.42 s / 3.91 s (3.10 s p95 before) | p95 < 100 ms: **not met** |
| D3 leaderboard read p95 | 20.7 ms (1.62 s before) | |
| D3 leaderboard_live lag p50 / p95 (45 samples) | 7.0 ms / 15.7 ms (2.55 s p95 before) | p95 < 500 ms: **met** |
| D4 boot replay, 1 001 805 events | 20.2 s (52.3 s before) | < 5 s: **not met** |
| D4 rebuild / bulk load | 15.0 s / 41.8 s | |
| D4 snapshot effect | 127 ms -> 5.8 ms, equal | |

- Profile behind D7: `evidence/profile/` (ADR-0022). Votes stay single-file by ADR-0009; the vote
  target needs ADR-0023 (needs-miguel). The 5 s boot needs ADR-0024 (needs-miguel); a state
  snapshot was measured too slow (`evidence/volume/snapshot-probe.txt`).
- Other stacks: l07-aforo (3 containers) was up when D3 started; only l18-dp during D4. Host memory
  91-97 % (WSL page cache; 16 GB available inside WSL); no errors, no OOM kills.

## Wave 2 (ADR-0023, ADR-0024, E125-E127) — 2026-12-21

Miguel's green light for the wave-2 backlog. Same stack and digests; image rebuilt three times
under the image build lock with the 25 GB gate (34, 34 and 32 GB free; vhdx 47.9 GB); every timed
run held the conformance lock. Context files and figures in `evidence/docker-phase/` and
`evidence/wave2/`.

| run | before (`a12ce0a`, 2026-12-17) | wave 2 final image | target |
|---|---|---|---|
| acceptance on the stack | 59/59 + prod-mode | 59/59 + prod-mode, 476 CloudEvents valid, 14/14 types, 1 webhook signature | 59/59 |
| D1 contract + PostgreSQL suites (host, PG 17) | | 38/38 | |
| D3 throughput / errors (200 VU x 5 min) | 166.5 req/s / 0 % | 1 336.9 req/s / 0 % (402 767 requests, 286 309 events) | |
| D3 vote p50 / p95 / p99 | 1.67 / 2.42 / 3.91 s | 148 / 302 / 454 ms | p95 < 100 ms: **not met in the container** |
| D3 leaderboard read p95 | 20.7 ms | 197.6 ms | |
| D3 leaderboard_live lag p50 / p95 | 7.0 / 15.7 ms (45) | 92.2 / 214.7 ms (123) | p95 < 500 ms: **met** |
| D3 server-test memory peak | | 457 MiB (2 GiB limit) | |
| D4 boot replay, 1 001 805 events | 20.2 s | 14.0 s | < 5 s: recorded, not gated (ADR-0024) |
| D4 rebuild / bulk load | 15.0 s / 41.8 s | 11.2 s / 34.3 s | |
| `docker stop` of a Node PID 1 | 3.5 s and exit 137 (killed; plain node image, no handler, 2 runs) | 0.53 s and exit 0 (server image, 2 runs) | |

- The same code on the host server (same PostgreSQL container, 200 VU) meets the vote target:
  60 s runs 61-92 ms p95 at 4 119-4 669 req/s; 90 s run 85.8 ms p95 at 4 265.6 req/s
  (`evidence/wave2/`). In the container the vote p95 is 302 ms and the leaderboard read, which
  takes no lock, is also slower (198 ms p95), so the extra time is not the lane. The difference
  between host and container (one Node process in the WSL VM, requests through the Docker Desktop
  port forward) was not broken down in this run.
- The first two D3 attempts on the wave-2 image died with a V8 heap out-of-memory after ~137 k
  events (E127): a dispatcher run chained per response, one head query per published event.
  Fixed, then the 5 min run held 457 MiB.
- D4 heap after boot: 2 402 MB (2 237 MB before).

### D3 amendment: where the container gap comes from (2026-12-21/22)

The final-image D3 (vote p95 302 ms) was broken down with 60 s and 5 min runs at 200 VU, each
under the conformance lock (`evidence/wave2/d3-breakdown/summary.txt` and the JSON files beside
it). Other agents' stacks ran at the same time, so compare runs of the same session only.

| factor | measured (60 s unless noted) | share of the gap |
|---|---|---|
| CPU and memory limits | no CPU limit (`NanoCpus=0`); Node sees 16 CPUs (`os.availableParallelism`); `UV_THREADPOOL_SIZE` unset (4; pg and the ES256 verify do not use it); container 2 GiB | none: nothing throttles the container |
| Heap and GC | heap limit 1 072 MB in the container vs 4 192 MB on the host; over 5 min GC took 5.5 s (container) vs 5.3 s (host), max pause 44 ms vs 39 ms | none: ~2 % of the time in both |
| Docker Desktop port forward | k6 on the Windows host: 2 503 req/s, vote p95 110 ms; k6 in the server's network namespace: 3 099 req/s, 88 ms | ~20 ms p95, ~20 % of the throughput |
| OTLP exporter (Jaeger) | on: 2 483-2 503 req/s, vote p95 110 ms (3 runs); off: 2 865 req/s, 98 ms | ~12 ms p95, ~13 % of the throughput |
| Node inside the WSL VM vs on Windows | container without port forward 3 099 req/s, 88 ms vs host server 4 970 req/s, 59 ms | the rest |
| Run length and machine load | host server: 60 s 4 970 req/s, 59 ms; 5 min (busier machine) 2 347 req/s, 194 ms; container 5 min in the same session 573 req/s, 710 ms | both degrade over 5 min; the container more |

Decision (D3 amendment): **no change kept**.
- Nothing throttles the container and GC is not the cause, so there is no limit or heap setting
  to change.
- The port forward is part of how D3 is measured from the host.
- Tracing is part of the D2 stack, and the exporter is already bounded (E127). Sampling spans to
  win back ~13 % would trade observability for a benchmark.

The vote target is met on the host in 60 s runs (59-70 ms) and in the container without the port
forward (88 ms). It is **not met** over the full 5 min profile on this shared laptop, in the
container or on the host. Why both degrade over 5 min, more in the container and more when the
machine is busy, is the open item left in STATE.md.

Dispatcher off the request path (wave-3 item 4): the host A/B shows no cost. With the dispatch
after every response: 4 368.5 req/s, vote p95 70.0 ms. With no dispatch at all: 4 410.5 and
4 374.2 req/s, 70.7 and 70.2 ms. Since E127 collapsed the runs, the hook costs nothing
measurable, so it stays (the first hook run, 2 709.6 req/s, was a warm-up on a busy machine and
was repeated).

## Wave 3 (ADR-0025): vulnerability sweep — 2026-12-22

Both images moved to the official Alpine variants of the same versions, patched at build:
- the server image (`node:26.15.1-alpine`) drops npm, corepack and yarn;
- the postgres image (`postgres:17.12-alpine`, `deploy/postgres/Dockerfile`) drops gosu and runs as
  `postgres`.

Trivy 0.77.0 now finds 0 vulnerabilities, misconfigurations or secrets in either image. Before the
change it found 0 C / 78 H in the server image and 2 C / 104 H in the postgres image. Counts are in
`docs/security-notes.md` and `evidence/wave3/vuln-counts.txt`.

Both images were built under the image build lock with the 25 GB gate. The gate failed five
times, at 19-21 GB free, before it passed at 33-34 GB. All Trivy scans used the shared cache under
`trivy.lock`.

| run (Alpine stack) | result |
|---|---|
| acceptance | 59/59 + prod-mode, 476 CloudEvents valid, 14/14 types, 1 webhook signature (`evidence/wave3/acceptance.txt`) |
| D1 contract + PostgreSQL suites (host to the Alpine PostgreSQL) | 39/39 |
| D3, 200 VU x 5 min (busy machine) | 1 005 req/s, 0 % errors; vote p50/p95/p99 144 / 486 / 1 399 ms; lag p95 2.26 s (94); server-test peak 370 MiB (`evidence/wave3/d3-load-alpine.json`) |
| image size | server 434 -> 321 MB; postgres 706 -> 444 MB |
| `docker stop` server | 1.21 s, exit 0 |

The before/after and mixed-stack 60 s runs are in ADR-0025 and `evidence/wave3/base-ab/`. Run-to-run
noise on the shared laptop is up to 1.5x. The stacks with the Alpine postgres averaged 1 464 req/s,
against 1 892 for those with the Debian postgres (4 runs each); the Alpine server image costs
nothing measurable.

### D3 amendment 2: the 5 min slowdown (2026-12-22)

The 60 s versus 5 min gap was traced with a CPU profile and heap snapshots of a 5 min host run of
the old code (`evidence/d3-amendment-2/`):
- The live heap grew with the log: 164 MB at minute 1, 502 MB at minute 4, and 964 MB after a GC
  at the end of the run.
- Per event the old code kept about five objects and six strings: a prebuilt CloudEvent for every
  published event (id, source, type, subject, time and a data object, each from a fresh string)
  and an audit-timeline row object.
- The profile's GC share (2 % then 21 %) is not used as a figure: the heap snapshot at minute 1
  left heap tracking on for the rest of the run. `--trace-gc` without the inspector is the
  measure.

Fix:
- The integration feed keeps the log position of every published event in a typed column. It
  keeps the CloudEvents built only for the last `FEED_WINDOW` (10 000) seqs, which is where the
  dispatcher reads, and rebuilds older ones from the log with the same seq, id and content.
- The audit timeline is stored as typed columns with interned strings.
- Tests: `packages/application/test/feed-window.test.ts` and the audit column test in
  `packages/projections/test/read-model.test.ts`.

Host server, 200 VU x 5 min, PostgreSQL 17 Alpine container, k6 on the host. Each run was alone
under the FIFO lock with no build running, on a machine with no other bench:

| run | code | req/s | vote p50 / p95 / p99 ms | lag p95 ms (n) | GC pauses (scavenge + mark-compact) | live heap after the last GC | zone start/end |
|---|---|---|---|---|---|---|---|
| fix1 (10:19) | windowed feed | 4 886.4 | 45.9 / 64.2 / 82.8 | 24.1 (215) | 6.7 + 0.3 s, max 8 ms | 48.8 MB | 91 / 90 C |
| base2 (10:25) | old | 4 857.9 | 46.0 / 64.6 / 82.1 | 25.6 (215) | 8.6 + 0.4 s, max 37 ms | 964.2 MB | 91 / 89 C |
| fix2 (10:56) | windowed feed | 4 830.9 | 46.1 / 64.5 / 97.0 | 24.6 (215) | 6.8 + 0.2 s, max 8 ms | 51.9 MB | 84 / 90 C |
| base1 (07:14, earlier session) | old | 4 417.8 | 48.5 / 79.9 / 106.0 | 36.6 (211) | | | not read |

What this shows:
- **The host does not slow down over 5 min on a quiet machine**, with the old code or the new: the
  vote p95 stays at 64-80 ms, and the target (< 100 ms) is met.
- The earlier 59 -> 194 ms ran while other agents' benches and builds shared the laptop.
  Contention, not the code, caused that slowdown.
- At 82-91 C the thermal zone did not stop the target being met. The earlier runs have no
  temperature reading, so throttling cannot be ruled in or out as a share of their slowdown.
- The fix does not change throughput or latency at 5 min. It cuts the live heap from 964 MB to
  49-52 MB, GC pauses from 9.0 to 7.0 s, and the longest pause from 37 to 8 ms. It is kept
  because:
  - the old heap grew by about 1 GB per million events, against a 1 072 MB V8 limit in the
    container;
  - D4 recorded 2.4 GB after a 1 M-event boot.

D3 in the container on the Alpine stack with the fix: 200 VU x 5 min, quiet machine, zone 87 -> 85 C.
- Throughput: 2 319.3 req/s with 0 % errors (698 870 requests).
- Vote p50 / p95 / p99: 87.8 / 126.8 / 154.6 ms. Leaderboard p95: 95.1 ms.
- leaderboard_live lag p50 / p95: 62.0 / 100.8 ms (134 samples).
- server-test peak: 190 MiB. Before the fix it was 457 MiB (wave 2) and 370 MiB (wave 3).

The vote p95 is still above 100 ms in the container. The remaining gap is the one the first
amendment measured: the Docker Desktop port forward (~20 ms) and Node in the WSL VM.

## D3 with the token cache (2026-12-26)

Each request verified the Ed25519 signature of its token, 111 us of CPU. The server now keeps the tokens it has already
verified and still checks the expiry of each request. Four runs of `judging-rush` in alternate order (200 VU x 3 min, the
Linux build of k6 2.3.0 inside the WSL VM, a new stack each time; `evidence/token-cache/`):

| code | req/s | vote p50 / p95 / p99 ms | leaderboard p95 ms | lag p95 ms (n) |
|---|---|---|---|---|
| v1.1.1 | 1934 | 106.5 / 150.9 / 184.4 | 106.9 | 104.3 (69) |
| with the cache | 2644 | 81.2 / 121.2 / 149.6 | 78.4 | 73.3 (76) |
| v1.1.1 | 1851 | 110.1 / 153.9 / 183.0 | 118.7 | 100.4 (68) |
| with the cache | 2995 | 73.0 / 101.4 / 124.7 | 65.2 | 58.2 (86) |

Every pair improves. The vote p95 is still above the 100 ms target in the container. The machine was not quiet, other
builds were running, so these figures compare the two versions with each other and not with the previous sections.
