# Architecture

KataJam on an event log. The write side decides and appends events; the read side folds them into
projections. Decisions behind each part are in [adr/](adr/).

## Units and dependency rules

```
                 ┌──────────── apps/server (composition root) ────────────┐
                 │                                                        │
adapters/rest ──►│ packages/application ──► packages/domain (deciders)    │
adapters/pg  ───►│        │                 packages/projections ──► domain│
adapters/crypto ►│        └──► packages/eventstore (port + memory adapter) │
adapters/notifications                                                    │
                 └────────────────────────────────────────────────────────┘
apps/replay-viewer ──► application + domain + projections + eventstore (browser build)
cli/ ──► adapters/pg + apps/server + seed loader (second composition root, ADR-0013)
packages/shared: technical platform from L13 (chassis, problems, tokens, time), no domain
```

dependency-cruiser (`.dependency-cruiser.cjs`) enforces, with severity error in `make ci`:

| Rule | Meaning |
|---|---|
| `deciders-are-pure` | `packages/domain` imports nothing outside itself |
| `projections-only-domain` | projections import only domain and the event store |
| `projections-see-the-store-as-types` | ... and the event store only type-only (the envelope; erased in the browser build) |
| `eventstore-is-generic` | the event store knows no KataJam type |
| `application-through-ports` | application imports no adapter, app, CLI or `packages/shared`; it reaches them through ports |
| `core-is-node-free` | domain, eventstore, projections and application import no `node:` module |
| `viewer-runs-the-core-only` | the replay viewer imports only the four core packages and the vendored seed snapshot |
| `adapters-do-not-know-each-other` | no adapter imports another |
| `core-does-not-know-the-apps` | production code in `packages/` and `adapters/` never imports `apps/` or `cli/` |
| `cli-composes-pg-and-the-server` | of the adapters and apps, the CLI uses only `adapters/pg` and `apps/server` |
| `apps-do-not-know-the-cli` | no app imports `cli/` |
| `shared-is-technical` | `packages/shared` has no domain import |
| `no-circular`, `not-to-unresolvable` | no cycles, no broken imports |

## Write side

- **Deciders** (ADR-0003): `Jam`, `Team`, `Submission`, `Ballot`, `ResultSheet`, `Participant`.
  Each is `decide(command, state) → events` and `evolve(state, event) → state`, pure and
  synchronous. Invariants that span streams (team name unique per jam, one team per participant,
  one ballot per rater) are checked against the write-side index (ADR-0009).
- **Command handlers** (`packages/application`): load state, decide, `append(streamId,
  expectedVersion, events)`. A version clash is `409 concurrent-modification`. A per-process
  lane runs commands that create or change cross-stream facts one at a time (ADR-0009); ballot
  commands share it and their appends are group-committed in one statement (ADR-0023).
- **Scheduled transitions** (ADR-0010): phase changes that fall due (submission close, judging
  end) are committed lazily, before the next command that touches the jam.
- **Event store** (ADR-0001, ADR-0008): own implementation over Kysely; PGlite at runtime, a
  memory adapter for tests, the same port contract tests for both. Insert-only `events` table with
  a global position and a per-stream version; snapshots table; subscription by global position.
- **Schema evolution** (ADR-0016): `RatingCast` v1 is upcast to v2 at the store boundary; a frozen
  v1 corpus is loaded in the tests.
- **Erasure** (ADR-0006, ADR-0017): personal fields are encrypted with one AES-256-GCM key per
  participant at the store boundary. Erasing a participant deletes the key; readers then see
  `[erased]`. The log is never rewritten.

## Read side

- Six projections (`packages/projections`): `jam_view`, `team_view`, `submission_list`,
  `leaderboard_live`, `leaderboard_final`, `audit_timeline`. Each is a pure reducer over events in
  global order with a checkpoint.
- **In process memory** (ADR-0015, amends ADR-0004): the read model lives in memory and is rebuilt
  from the log at boot. Responses say `X-Consistency: eventual` and `X-Projection-Position`;
  `?minPosition=` waits until the projection reaches a position (read-your-writes) (ADR-0012).
- **Time travel** (ADR-0007, ADR-0014): `?asOf=` replays the log up to an instant in memory, bounded.
  Stream inspection and projection lag are extension endpoints.
- **Integration**: the published feed and webhooks (HMAC-signed) are dispatched from the log
  (`adapters/notifications`).

## Tools over the log

- **CLI** (ADR-0013): `es:rebuild`, `es:replay`, `es:inspect` over the `EventStore` port, on a data
  directory or the seed.
- **Replay viewer** (ADR-0018): a static Vite build that runs the real use cases and projections in
  the browser, with a time slider over the leaderboard.

## Change scenarios

CS1-CS5 were built with the base against the full contract; each `change/csN` branch turns one on
by listing it in `kata.config.json` `changeScenarios` (ADR-0019). See [CHANGE-SCENARIOS.md](CHANGE-SCENARIOS.md).

## Known gaps

- **Snapshots are not in the load path.** ADR-0005 describes a snapshot every 100 events. The store
  implements `saveSnapshot`/`loadSnapshot` (port contract tested) and `scripts/volume.ts` measures
  the effect (10,000-event stream: 68.8 ms full fold, 0.6 ms from a snapshot), but the handlers load
  state from the write-side index and never read or write snapshots. ADR-0020 keeps them as a store
  capability until the durable store uses them for boot.
- **Boot replay above the ADR-0015 threshold at volume.** At 1,001,805 events the boot replay takes
  10.3 s (old trigger 5 s) and 2.26 GB of heap (`evidence/volume/volume.json`). ADR-0020 moves the
  5 s target to the durable store: boot from a persisted snapshot plus the tail (docker-phase D4).
- **Runtime store is not durable.** The server opens PGlite in memory and creates a fresh vault key
  per process; a restart starts an empty log. Postgres 17 runtime is part of the Docker phase.
