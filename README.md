# Kata CQRS + event sourcing — KataJam with an event log as the source of truth

[Español](README.es.md)

KataJam (a game-jam platform: jams, teams, submissions, ratings, results) built with an
**event-sourced write side** and **CQRS projections** on the read side. It passes the common
KataJam black-box contract (46 base Hurl scenarios + change scenarios CS1-CS5, vendored
read-only from `r2-katajam-spec` `spec-v1.0.0` under `contract/katajam-spec`) and is measured
against L13, the same product on a single hexagonal + DDD model.

- Every state change is an event in an insert-only log (`append` with expected version,
  `409 concurrent-modification` on a clash).
- Pure deciders: `decide(command, state) → events`, `evolve(state, event) → state`. The same
  deciders run in Node and in the static replay viewer.
- Six projections (`jam_view`, `team_view`, `submission_list`, `leaderboard_live`,
  `leaderboard_final`, `audit_timeline`) fold the log in global order; reads are eventual
  (`X-Consistency: eventual`, `X-Projection-Position`) and `?minPosition=` gives
  read-your-writes.
- Time travel: `GET /api/v1/jams/{slug}/leaderboard?asOf=<ISO-8601>` replays the log up to an
  instant.
- Schema evolution (`RatingCast` v1 → v2 upcaster) and GDPR erasure by crypto-shredding
  (one AES-256-GCM key per participant; deleting it turns personal fields into `[erased]`).

## Run it

Needs Node.js 26+ (native TypeScript and `Temporal`) and pnpm 10 (`npx -y pnpm@10.34.9`).

```sh
make setup        # dependencies, pinned Hurl 8.1.0, pre-push hook (Linux: put Hurl 8.1.0 on PATH first)
make server       # test-mode server on 127.0.0.1:21800 (STORE=pglite|memory)
make conformance  # the KataJam suite on 21800 (+ prod-mode check on 21801)
make ci           # full local gate: format, lint, types, dependency rules, tests, conformance, security
```

Event-log CLI (prints JSON):

```sh
pnpm kata es:rebuild leaderboard_final --seed   # rebuild a projection from the seed log
pnpm kata es:replay --to 2000 --seed            # read model as of a global position
pnpm kata es:inspect team-<id> --seed           # one stream, decoded
```

Replay viewer: `make viewer && make viewer-serve` → <http://127.0.0.1:21820/> (static, 694,877 B,
time slider over the leaderboard, runs the same deciders in the browser).

### Ports

| Port | What |
|---|---|
| 21800 | Server, test mode (`make server`, `make conformance`) |
| 21801 | Server, prod mode (conformance prod-mode check) |
| 21820 | Replay viewer preview (`make viewer-serve`); default port of the CLI's in-process seed server |
| 21832, 21833 | In-process seed servers of the volume test and `scripts/volume.ts` |
| 8080 | Contract port of the conformance image (Docker phase) |

All local ports bind to 127.0.0.1 inside the protocol block 21800-21899.

## Architecture

```
packages/domain       deciders (pure TS, no Node): Jam, Team, Submission, Ballot, ResultSheet, Participant
packages/eventstore   EventStore port, memory adapter, snapshots, subscription by global position
packages/projections  six projections as pure reducers + checkpoints
packages/application  command handlers (load → decide → append), queries, permissions
packages/shared       technical platform reused from L13 (chassis, problems, tokens, time)
adapters/{pg,rest,crypto,notifications}   apps/server   apps/replay-viewer   cli/
```

Dependency rules are enforced by dependency-cruiser in `make ci`. Details:
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Operations: [docs/RUNBOOK.md](docs/RUNBOOK.md).
Decisions: [docs/adr/](docs/adr/) (20 ADRs). Change scenarios:
[docs/CHANGE-SCENARIOS.md](docs/CHANGE-SCENARIOS.md).

## Measurements

From `metrics/kata-metrics.json` (kata-metrics.v1) and `evidence/volume/volume.json`, measured on
the local development PC (Intel Core Ultra 7 258V, 8 vCPU, 32 GB, Windows 11, Node 26).

| Metric | Value |
|---|---|
| Conformance | 59/59 Hurl files (46 base + CS1-CS5) + prod-mode; 476 events checked, 0 invalid, 14/14 event types |
| Line coverage | 94.35 % (domain/eventstore/projections ≥ 90 % enforced) |
| Mutation score, deciders (domain) | 92.32 % (StrykerJS, threshold 85 %) |
| Source size | 5,499 non-blank lines in 42 files (tests excluded); 5,157 without comment-only lines |
| Seed rebuild (4,089 events) | 12 ms for `leaderboard_live` (`pnpm kata es:rebuild leaderboard_live --seed`, one run; target < 5 s) |
| 1 M-event rebuild (1,001,805 events, 882,000 streams, memory) | 3.34 s, ≈ 300,000 events/s |
| Write-side boot replay at 1 M events | 10.3 s (in-memory runtime; the 5 s target applies to the durable store, ADR-0020) |
| Heap after boot at 1 M events | 2.26 GB |
| Load one 10,000-event stream | 68.8 ms full fold, 0.6 ms from a snapshot |

Not measured yet (Docker phase, listed in `pending`): judging-rush load, p50/p95/p99, RSS, cold
start, container image, ZAP.

### Findings from the volume test

- **Snapshots are not used by the command handlers.** The event store implements
  `saveSnapshot`/`loadSnapshot` and the effect is measured above, but the handlers read state from
  the in-memory write index (ADR-0009), which already holds every aggregate. ADR-0020 narrows
  ADR-0005: snapshots are a store capability until the durable store uses them for boot.
- **The boot replay crosses the old ADR-0015 threshold.** At 1 M events the write side needs 10.3 s
  to rebuild its index and read model at boot (5 s trigger), with 2.26 GB of heap. The in-memory
  runtime starts empty after a restart, so ADR-0020 moves the 5 s target to the durable store:
  boot from a persisted snapshot plus the tail, checked in the Docker-phase volume run (D4).

## L13 comparison

Same contract, same seed, same suite. L13 is one hexagonal + DDD model with a relational store;
L18 keeps an event log and derives every read.

| | L13 hexagonal + DDD | L18 CQRS + ES |
|---|---|---|
| Conformance | 59/59 + prod-mode | 59/59 + prod-mode |
| Code lines / files (non-blank, no comment-only lines) | 5,862 / 36 | 5,157 / 42 |
| Line coverage | 93.65 % | 94.35 % |
| Mutation score (core) | 93.44 % | 92.32 % |
| Reads | strong | eventual, `?minPosition=` for read-your-writes |
| History and audit | audit table | the log itself; `asOf` time travel; stream inspection |
| Erasure (CS5) | delete / anonymise rows | crypto-shredding: the log stays immutable |
| Schema change (CS1) | migration | upcaster; frozen v1 corpus still loads |

The two size totals count different unit sets (L13 includes a 1,293-line browser composition;
L18 includes the 227-line replay viewer and the 286-line CLI).

Change scenarios do not compare one to one: L13 built each scenario after the base, while L18
built every scenario with the base against the full contract and each `change/csN` branch only
turns one on (ADR-0019, revisable by Miguel). L18's branch diffs (CS1 4 files / +103, CS2-CS5
2 files / +5 each) measure switching a pre-built behaviour on; L13's (6-9 files, +38 to +352)
measure building it. `docs/CHANGE-SCENARIOS.md` also gives a pre-landed size estimate.

## When NOT to use event sourcing

- **The business does not ask questions about the past.** If nobody needs "what did the leaderboard
  look like at 18:00" or a full audit trail, the log is cost without payoff; a relational model
  (L13) is simpler.
- **Strong read-after-write everywhere.** Eventual projections need `minPosition`-style plumbing
  or a wait in every client flow that reads its own writes.
- **Mostly CRUD with few rules.** Deciders, events, projections and upcasters are four artefacts
  where one table and one form would do.
- **Personal data you must truly delete.** An immutable log forces crypto-shredding and key
  management; deleting a row is far easier to explain to an auditor.
- **Large logs without a plan for boot.** This kata rebuilds everything in memory at start-up;
  at 1 M events that is 10 s and 2.3 GB. Production needs persistent projections and snapshots
  in the load path from day one.
- **A team new to the pattern on a deadline.** Versioning events, replaying projections and
  debugging eventual reads are skills; the first mistakes live in the log forever.

## Kafka and Redis (E8, ADR-0021)

Opt-in with `KATA_KAFKA_BROKERS` and `KATA_REDIS_URL`: every published CloudEvent also goes to a
Redpanda topic (`katajam.events`, one partition, key = subject); a consumer folds it into a Redis
leaderboard (idempotent, deduped by `seq`); the dispatcher cursor is kept in Redis, so a restart
resumes instead of skipping events. REST reads stay on the in-process read model (ADR-0015).
Verify with real containers (pinned images, torn down after): `make e8-integration`. The test
asserts the Redis leaderboard equals `leaderboardLive` for every seeded jam.

## Docker phase

PostgreSQL 17 runtime, Mailpit, Jaeger, judging-rush load and the 1 M-event run on Postgres need
Docker: `odd/tasks/docker-phase.md`.

## More

- `SPEC.md` — scope and targets · `STATE.md` — current state · `CHANGELOG.md` — releases
- `docs/development-report.md` — generated from `devlog/` (`make report`)
- `katajam.impl.yaml` — implementation manifest (r2-impl.v1)
