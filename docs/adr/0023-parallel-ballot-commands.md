# ADR-0023: Ballot commands outside the exclusive command lane (proposal)

- Status: proposed · needs-miguel (amends accepted ADR-0009: "commands run one at a time per process")
- Date: 2026-12-17
- Deciders: Miguel (the change contradicts an accepted ADR); proposed by the L18 principal engineer (agent)

## Context
After ADR-0022 the command lane carries commands only and is still ~100 % busy under load: at
50 VU on the host profile a command holds it 6.3 ms (`sync` 2.4 ms + one-statement append 3.9 ms),
and the vote p95 is 475 ms. `judging-rush` is closed-loop with no think time, so by Little's law a
vote p95 under 100 ms with 200 VUs needs roughly 2 000 req/s; one lane at a few ms per command
tops out at a few hundred commands per second whatever the round-trip cost. The D3 vote target
cannot be met while every command waits for every other one.

ADR-0009 serializes commands so that a cross-stream fact read from the write index cannot go
stale before the append: handle uniqueness, one team per participant and jam, team name and jam
slug uniqueness. A vote (`castRating`, `withdrawRating`, `declareConflict`) creates none of those
facts. It reads the jam phase, team membership and the rater's conflicts, and appends to its own
ballot stream `ballot-<rater>-<submission>`, guarded by its expected version.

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

Votes are 70 % of the profile and run single-file: in the final run 35 266 votes in 300 s, about
117 per second, so each vote holds the lane about 8.5 ms in the container. With 200 closed-loop VUs
the vote latency is the lane queue; queries and the lag already meet their budgets.

## Proposal
- A read-write lane: commands that create or change cross-stream facts (registration, jams, teams,
  membership, submissions, webhooks, deletions, phase transitions) take it exclusively, as today;
  ballot commands take it shared and run in parallel with each other.
- A ballot command still runs `refreshAll` first when a transition is due (exclusive), and is
  decided from the index as today. Its append is guarded by the ballot stream's expected version,
  so two votes of one rater on one submission still conflict (optimistic concurrency, retried
  once as the HTTP contract allows).
- Facts a vote reads can only change under the exclusive lane, so they cannot change while a
  shared holder decides.
- Absorbing appends into the index and numbering the published feed stay in global-position
  order: concurrent appends are absorbed through `sync` from the store (which orders them),
  not from each command's own result.

## Cost
- Code: a two-mode lane in `usecases.ts`, a command class per handler, absorb through `sync`
  ordered by global position, one retry on a ballot-stream conflict: about 2-3 days with tests
  (unit, a concurrent-votes property test on the feed numbering, contract on PostgreSQL), plus a
  D3 rerun.
- Risk: feed numbering and index order under concurrent appends; covered by the property test.

## Consequences if accepted
- + Votes scale with the connection pool instead of one lane; expected to approach the D3 vote
  target. To be measured with D3 again.
- - Two classes of command and a lock with two modes; the feed numbering must stay gap-free and
  in log order (contract test plus a property test with concurrent votes).
- Alternative: group commit (decide several queued commands, append them in one transaction).
  Keeps one lane but couples unrelated commands' failures; not preferred.

## Decision needed
Miguel: accept (and amend ADR-0009 to "one at a time for fact-creating commands"), or keep
ADR-0009 and record the D3 vote target as not reachable with single-file commands.
