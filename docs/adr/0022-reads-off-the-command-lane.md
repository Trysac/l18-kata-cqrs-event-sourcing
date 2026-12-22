# ADR-0022: Reads leave the command lane; one statement per single-stream append

- Status: accepted · revisable-por-miguel · within ADR-0009, ADR-0010 and ADR-0012 (no change to them) · docker-phase D7 · amended by ADR-0023 (2026-12-21: a read that finds the head past the index catches up through a single-flight reader outside the lane, and the head query is shared by concurrent callers)
- Date: 2026-12-17
- Deciders: L18 principal engineer (agent), delegated by the portfolio manager (D7 is internal and reversible)

## Context
D3 (judging-rush, 200 VU, PostgreSQL 17) measured vote p95 3.10 s and leaderboard_live lag p95
2.55 s after E123. The cause was inferred; it is now profiled (`evidence/profile/`, harness
`lane-profile.sh` with the temporary instrumentation in `lane-profile.patch`): host server on the
compose PostgreSQL, `judging-rush` at 50 VU for 60 s, per-lane queue wait and hold, time in every
store call, event-loop utilization (ELU) and a `--cpu-prof` profile.

| before (`a69357f`) | value |
|---|---|
| throughput | 111 req/s |
| lane entries in ~70 s: command / sync / query | 4 468 / 9 952 / 1 966 |
| lane hold, summed | 42.6 + 17.7 + 4.5 = 64.8 s of ~70 s (lane ~93 % busy) |
| mean queue wait before entering the lane | 260 ms |
| ELU | 0.25-0.40; CPU profile 75 % idle |
| command hold | 9.5 ms: `appendBatch` 7.1 ms (BEGIN, version check, insert, COMMIT) + `sync` 2 ms |

The lane is saturated while the CPU idles: requests queue behind PostgreSQL round-trips held under
the ADR-0009 mutex. Reads entered the lane too: every authenticated request (`findUser`), the
dispatcher after every response (`events`), webhook routing and every GET query (`refreshAll`)
ran `sync` inside it, so each request queued 2-3 times.

## Decision
- Reads of the write index (`findUser`, `participant`, `events`, `fingerprint`, `webhookTargets`,
  `stream`) and queries do not enter the lane in the common case. They read the store head (one
  round-trip, outside the lane) and enter the lane to `sync` only when the head is past the index:
  another writer appended, or one of this process's appends has not been absorbed yet. Every
  append of this process is absorbed before the lane is released, so with one writer (ADR-0009)
  the index is current.
- A query enters the lane for `refreshAll` only when a scheduled transition is due (in-memory check
  on the index, ADR-0010), and then waits for the read model to reach the store head at call time,
  or the index position after a refresh (ADR-0012, unchanged).
- Commands are unchanged: one at a time behind the mutex, `refreshAll` first (ADR-0009, ADR-0010).
- `PgEventStore.appendBatch` with one stream runs one `INSERT ... SELECT` that checks the expected
  version and inserts in the same statement (1 round-trip instead of 4). A stale version inserts
  nothing and burns no sequence value, as before; a concurrent winner still hits the
  `(stream_id, stream_version)` unique key. Multi-stream batches keep the transaction.
- The read model keeps an active-ratings count per submission, so a live leaderboard read does not
  allocate the ratings it only counts.

## Measured on the compose stack (200 VU, 5 min, PostgreSQL 17, test-mode server in Docker)

| run | image | throughput | errors | vote p50 / p95 / p99 | leaderboard read p95 | lag p95 (n) |
|---|---|---|---|---|---|---|
| D3 first run | before E123 | 28.1 req/s | 0 % | 8.31 s / 12.50 s / 18.13 s | 6.67 s | 6.76 s (10) |
| D3 after E123 (`a69357f`) | before ADR-0022 | 98.9 req/s | 0 % | 2.41 s / 3.10 s / 3.36 s | 1.62 s | 2.55 s (29) |
| D3 final (`a12ce0a`) | after ADR-0022 | 166.5 req/s | 0 % | 1.67 s / 2.42 s / 3.91 s | 20.7 ms | 15.7 ms (45) |
| target | | | | p95 < 100 ms | | p95 < 500 ms |

Host profile (50 VU, 60 s, `evidence/profile/`): before ADR-0022 111 req/s, vote p95 742 ms,
leaderboard p95 371 ms, lag p95 358 ms, command hold 9.5 ms, lane ~93 % busy, CPU 75 % idle;
after: 222 req/s, vote p95 475 ms, leaderboard p95 12 ms, lag p95 13 ms, command hold 6.3 ms, lane
~100 % busy with commands only. Final run context (`evidence/docker-phase/d3-load.context.json`):
l07-aforo's stack (3 containers) was up at the start, host memory 96-97 % (WSL page cache; 16 GB
available inside WSL), run under the machine-wide conformance lock.

## Consequences
- Same harness after the change (`after-d7-reads.*`): 222 req/s, lane entries 9 226 commands and
  104 syncs, leaderboard read p95 371 -> 12 ms, leaderboard_live lag p95 358 -> 13 ms, vote p95
  742 -> 475 ms, command hold 9.5 -> 6.3 ms. The lane is still ~100 % busy, now with commands only.
- + Queries and the lag no longer depend on the command load.
- - Each read costs one head round-trip outside the lane; it runs in parallel on the pool.
- - Commands stay single-file. Under 200 closed-loop VUs the vote latency is the lane queue
  (about VUs x command hold), so the D3 vote target (p95 < 100 ms) needs commands that do not
  share facts to run in parallel: that changes ADR-0009 and is proposed in ADR-0023 (needs-miguel).
- Tests: `packages/application/test/read-lane.test.ts` (reads and queries answer while a command
  holds the lane; another writer's events are still seen; a due transition is applied before a
  query); the event-store contract on memory, PGlite and PostgreSQL covers the new append.
