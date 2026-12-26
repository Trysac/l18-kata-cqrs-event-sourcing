# Changelog

All notable changes to this kata. Versions follow semver; the KataJam contract it implements is
pinned in `kata.config.json` (`spec-v1.0.0`).

## [1.1.2] — 2026-12-26

### Changed
- The server keeps the tokens it has verified instead of checking the same signature in each request. The expiry is
  still checked every time. In the container the vote p95 went from 151-154 ms to 101-121 ms (`docs/docker-phase.md`).

### Fixed
- `scripts/docker-load.ts` ignored `K6_BIN`, so the load profile could not run on Linux.

## [1.1.1] — 2026-12-16

### Fixed
- `portfolio.yaml`: `visibility` aligned to the repo's actual GitHub visibility (public) and the
  repo link added; the journal records the E8 post-fix review PASS.

## [1.1.0] — 2026-12-14 (E8)

### Added
- Redpanda publication (`KafkaNotifier`) and a Redis leaderboard projection with an idempotent
  consumer; durable dispatcher cursor in Redis (ADR-0021, closes D5). Opt-in via
  `KATA_KAFKA_BROKERS` and `KATA_REDIS_URL`; `make e8-integration` proves it on real containers.

## [1.0.0] — 2026-12-01 (tagged after the fresh closing review PASS, T18)

### Added
- Own event store over Kysely (ADR-0001, ADR-0008): insert-only `events` table with a global
  position and a per-stream version, optimistic concurrency (`409 concurrent-modification`),
  snapshots, subscription by global position. PGlite at runtime, a memory adapter for tests, one
  port contract suite for both.
- Pure, Node-free deciders for Jam, Team, Submission, Ballot, ResultSheet and Participant
  (ADR-0003) with given/when/then tests and properties; cross-stream invariants checked against a
  write-side index (ADR-0009); lazy scheduled phase transitions (ADR-0010).
- Six projections (`jam_view`, `team_view`, `submission_list`, `leaderboard_live`,
  `leaderboard_final`, `audit_timeline`) rebuilt in memory at boot (ADR-0015); eventual reads with
  `X-Consistency`, `X-Projection-Position` and `?minPosition=` (ADR-0012).
- Extensions marked `x-kata-extension`: `?asOf=` time travel, stream inspection (organizer-only,
  personal fields redacted) and projection lag (ADR-0007, ADR-0014).
- Upcasting of `RatingCast` v1 to v2 at the store boundary with a frozen v1 corpus (ADR-0016).
- Crypto-shredding: one AES-256-GCM key per participant, wrapped by a per-process master key;
  erasure deletes the key and readers see `[erased]` (ADR-0006, ADR-0017).
- CLI `es:rebuild`, `es:replay`, `es:inspect` over the `EventStore` port (ADR-0013).
- Replay viewer: a static Vite build (694,877 B with the seed) that runs the real use cases and
  projections in the browser with a time slider (ADR-0018).
- Change scenarios CS1-CS5, measured (ADR-0019).
- Volume test (`make volume`), `metrics/kata-metrics.json`, devlog, three reviews in
  `docs/reviews/`, English and Spanish READMEs, runbook and architecture notes.

### Measured
- 59/59 black-box Hurl files (46 base + 13 change-scenario), 476 CloudEvents checked, 0 invalid,
  14 event types, production mode checked.
- Line coverage 94.35 %, core mutation score 92.32 %, 0 dependency-rule violations, 0 cycles.
- 1,001,805 events: projection rebuild 3.34 s, write-side boot 10.3 s with 2.26 GB of heap
  (`evidence/volume/volume.json`).

### Known gaps
- Runtime store and vault master key live in memory; durable PostgreSQL 17 is the Docker phase.
- Boot from a persisted snapshot plus the tail under 5 s is debt for the durable store
  (ADR-0020, docker-phase D4).
- Webhook URLs are not checked against internal addresses (security review S1).
- The browser viewer cannot erase a participant: the core's hasher port is synchronous and Web
  Crypto is asynchronous (ADR-0018).
