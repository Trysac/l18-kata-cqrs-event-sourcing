# ADR-0023: Ballot commands share the lane; their appends are group-committed

- Status: accepted (2026-12-21, green light from Miguel for wave-2 backlog item 3) · amends ADR-0009 ("commands run one at a time per process" now reads "commands that create or change cross-stream facts run one at a time")
- Date: 2026-12-17 (proposal, needs-miguel), 2026-12-21 (decision and implementation)
- Deciders: Miguel (accepted); designed and measured by the L18 principal engineer (agent)

## Context
After ADR-0022 the command lane carried commands only and was still ~100 % busy: at 50 VU on the
host profile a command held it 6.3 ms and the vote p95 was 475 ms; in the container at 200 VU the
vote p95 was 2.42 s at 166.5 req/s (final image `a12ce0a`, 2026-12-17). `judging-rush` is
closed-loop with no think time, so a vote p95 under 100 ms at 200 VU needs on the order of
2 000+ req/s: one lane at a few ms per command cannot get there whatever the round-trip cost.

ADR-0009 serializes commands so that a cross-stream fact read from the write index cannot go stale
before the append (handle, team membership, team name, jam slug). A ballot command
(`castRating`, `withdrawRating`, `declareConflict`) creates none of those facts: it reads the jam
phase, the team and the rater's ballot, and appends to its own stream
`ballot-<rater>-<submission>`, guarded by its expected version.

## Options
1. Keep ADR-0009 and record the vote target as not reachable (no cost, target missed).
2. Parallel ballot appends on separate connections. Positions would commit out of order on
   PostgreSQL (a sequence value is taken at insert, the row is visible at commit), so a reader at
   `readAll(after)` could pass a gap that fills later and lose the event (the write index, the feed
   and the projector all skip positions they have passed). Needs a commit-order guard (an advisory
   lock per append, or reading only below the oldest open transaction): more round-trips or a
   schema column.
3. **Ballots share the lane and are group-committed** (chosen): ballot commands decide in parallel
   under a shared lane; their appends queue and one writer at a time sends the whole queue as one
   statement (`appendEach`), where every append is accepted or rejected on its own expected version.
   One statement in flight per process keeps the log committing in position order, so readers need
   no gap logic; N votes cost one round-trip and one commit.
4. Group commit through the existing all-or-nothing `appendBatch`: one stale ballot would reject its
   whole group (couples unrelated votes). Rejected.

## Decision
- `Lane` (`packages/application/src/lane.ts`): a fair read-write lock. Commands that create or
  change cross-stream facts (registration, jams, teams, membership, submissions, webhooks,
  deletions, phase transitions) take it **alone**; ballot commands take it **together**. Waiters are
  served in arrival order, so votes cannot starve a fact-creating command.
- A ballot command checks, inside the shared lane, whether a scheduled transition is due; if so it
  runs as an exclusive command instead (refresh first, ADR-0010). The facts it reads only change
  under the exclusive mode, so they hold while it decides.
- Its append goes to the group: one flush at a time sends every queued append (at most 256, one per
  stream per statement) through `EventStore.appendEach`; accepted appends are absorbed into the write
  index and the published feed in position order before any caller resumes.
- A lost race on the ballot stream (`ConcurrencyError`) is decided again from the caught-up index, at
  most `BALLOT_ATTEMPTS` = 3 times; then the 409 `concurrent-modification` stands (unchanged HTTP
  contract). Two votes of one rater on one submission in flight: one is decided first (201), the
  other is decided again against it (200).
- `EventStore.appendEach` (port, ADR-0001): PostgreSQL/PGlite run one `INSERT ... SELECT` over
  `unnest`ed rows joined with each stream's current version; a stale append inserts nothing and burns
  no sequence value. If a writer outside the process wins a unique-key race in between, the group
  falls back to one append at a time. The memory store applies them in order.
- Reads of the write index no longer enter the lane to catch up (ADR-0022 entered it to `sync`): a
  single-flight reader absorbs from the store, which is safe because one append is in flight per
  process and absorbing is idempotent by position. The store head is asked with concurrent callers
  collapsed (one query in flight; later callers share the next one, which starts after their call,
  so it is still the head "at call time", ADR-0012). Paged reads stop at a short page instead of
  asking again for an empty one.

## Measured
Host harness (server on the host, compose PostgreSQL 17, test mode, `scripts/docker-load.ts`,
`judging-rush` 60 s per run, every run under the machine-wide conformance lock; files in
`evidence/wave2/`). base = `78ac5fb` (ADR-0022); after = this change.

| run | req/s | vote p50 / p95 / p99 | leaderboard p95 | lag p95 (n) | errors |
|---|---|---|---|---|---|
| 50 VU, base | 245.4 | 266.5 / 390.5 / 666.4 ms | 6.6 ms | 4.0 ms (33) | 0 % |
| 50 VU, after | 2 277.6 | 20.4 / 46.4 / 136.6 ms | 17.6 ms | 15.0 ms (47) | 0 % |
| 200 VU, base | 85.5 | 2 061 / 7 006 / 8 653 ms | 138.6 ms | 7.2 ms (9) | 0 % |
| 200 VU, after | 4 118.8 | 44.3 / 92.4 / 246.7 ms | 40.0 ms | 35.5 ms (45) | 0 % |
| 200 VU, base + head/short-page reads only (ablation) | 281.3 | 949 / 1 380 / 1 793 ms | 4.9 ms | 4.9 ms (18) | 0 % |
| 200 VU, after (rerun, one lock session with the ablation) | 4 668.7 | 47.2 / 61.1 / 76.6 ms | 37.1 ms | 26.4 ms (46) | 0 % |

The ablation shows where the gain comes from: collapsing the head queries alone lifts 200 VU from
85.5 to 281.3 req/s, but votes stay queued on the single lane (p95 1.38 s); the shared lane with
group commit is what brings the vote p95 under 100 ms. The two "after" rows are the same code at
different times of the day (other agents' benches running): read them as a range, 4 119-4 669
req/s and vote p95 61-92 ms.

A cache of verified demo tokens was also tried (ES256 verify was ~9 % of the server CPU in the
50 VU profile): the 200 VU run without it (the rerun row) was not slower than the run with it, so
it did not pay off measurably and was reverted (wave-2 rule).

Container figures (the D3 gate: final image, 200 VU x 5 min) are in `docs/docker-phase.md`
(wave 2 section).

On the compose stack (final wave-2 image, 200 VU x 5 min, `docs/docker-phase.md`): 1 336.9 req/s
(166.5 before), vote p95 302 ms (2.42 s before), lag p95 215 ms, 0 % errors. The vote target is met
by the host server and not by the container; the lock-free leaderboard read is slower there too
(198 ms p95), so the gap is outside the lane and is left open. The first container runs also
exposed E127 (dispatcher backlog), fixed before these figures.

## Consequences
- + Votes scale with the group size instead of one lane; the head and catch-up reads no longer
  queue on the 10-connection pool.
- + The log still commits in position order (one statement in flight per process), so the write
  index, the projector and the published feed need no gap handling, and the feed numbering stays
  contiguous (property test with random interleavings and write delays,
  `packages/application/test/ballot-lane.test.ts`; on PostgreSQL, `test/postgres/postgres.test.ts`).
- - Two classes of command and a two-mode lock. A new command that creates a fact must not be
  routed through `ballotCommand`; the ballot path refuses a multi-stream append.
- - Still one writer per database (ADR-0009): a second process would need its own commit-order
  guard (option 2).
- Tests: lane fairness and release; votes in one group; a fact-creating command waits for the votes
  in flight and runs alone; repeat votes re-decided; bounded retries; due transition; the
  `appendEach` contract (stale append rejected alone, no burned position, per-append `recordedAt`,
  concurrent groups on one stream) on memory, PGlite and PostgreSQL 17.
