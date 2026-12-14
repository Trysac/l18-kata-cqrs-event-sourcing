# ADR-0021: Redpanda publication and a Redis leaderboard with a durable dispatcher cursor

- Status: accepted · revisable-por-miguel · extends ADR-0012 and ADR-0015, closes docker-phase D5
- Date: 2026-12-14
- Deciders: L18 principal engineer (agent), line E8 (P4 "Kafka y Redis visibles")

## Context
The portfolio needs one repo where a Kafka-compatible broker and Redis are visibly doing real
work, proven against real containers (no mocks). Candidates reviewed on 2026-12-14:

| Repo | State | Verdict |
|---|---|---|
| L18 (this) | v1.0.0, event log is already the outbox, `LogDispatcher` has a notifier port, D5 (durable cursor) open | chosen |
| L04 | Go, v1.1.0; Redis appears only in its docker-phase plan | needs a new cache story, no outbox |
| Pulsegate | v1.0.0, in-memory adapters (its ADR-0003); Redpanda only in plan | would rewrite its core ports |
| L15 | v1.0.0, already on NATS JetStream | a second broker would duplicate, and C5 is working on it |

L18 is the only one where both technologies carry a function that exists today: the published
feed is the natural Kafka topic, `leaderboard_live` is the natural cached read model, and the
in-memory dispatcher cursor (ADR-0012) is a known weakness.

## Decision
- `KafkaNotifier` is one more `Notifier` of `LogDispatcher`. It publishes each CloudEvent to topic
  `katajam.events`, key = CloudEvent `subject`, headers `ce_id` and `ce_type`. The topic has one
  partition: the feed has a contiguous global `seq` and the leaderboard needs total order.
- `LeaderboardProjection` consumes the topic into Redis: teams, submissions and rater sets
  (`RatingCast` SADD, `RatingWithdrawn` SREM). The ranking is read from Redis with the same order
  as `leaderboardLive`: ratingsCount desc, createdAt, id. Writes are idempotent (HSET, SADD, SREM)
  and the applied `seq` is stored last, so redelivery of an event is a no-op.
- Delivery is at least once: kafkajs retries, the consumer dedupes by `seq`. No exactly-once claim.
- `RedisCursor` implements the dispatcher's `CursorStore`. The dispatcher saves the seq after each
  delivered event and a fresh process starts from the stored cursor, else from the head. This
  closes the "restart skips undelivered events" consequence of ADR-0012 and D5.
- Both are opt-in: `KATA_KAFKA_BROKERS` and `KATA_REDIS_URL`. Without them nothing changes, the
  contract suites and `make ci` stay Docker-free, and the in-process read model stays the source
  for REST queries (ADR-0015). Redis here is a derived, rebuildable projection, never a source of truth.
- Cursor safety (review finding): the Redis key is per store kind (`l18:dispatch:cursor:<store>`);
  a stored cursor past the log head is capped to the head; the test-mode reset rewinds and persists
  the cursor and drops every `l18:lb:*` key, because the published seq restarts at 1. A topic that
  still holds pre-reset events needs a fresh topic or consumer group (test mode only).
- Adapters do not import each other (dependency-cruiser): the consumer takes a structural
  `EventSink`, the cursor is structurally a `CursorStore`.

## Proof
Proven 2026-12-14 on real containers: the Redis leaderboard equals `rm.leaderboardLive(slug)` for every seeded jam and the Redis cursor equals the applied seq. The first run failed twice and taught two things: the test read the cursor before the dispatcher finished (now waits until the cursor is stable and applied equals it), and a topic that survives a previous run replays old events whose seq collides with the new run, so the script always tears down first (`scripts/e8-integration.mjs`; a fresh topic per run).

`make e8-integration` starts `docker-compose.e8.yml` (pinned `redpanda:v25.1.9`, `redis:8.0.3-alpine`,
loopback ports, memory capped), loads the KataJam seed through the real server, and asserts that
the Redis leaderboard equals `rm.leaderboardLive(slug)` for every jam and that the cursor in
Redis equals the last dispatched seq. It tears the stack down with `down -v`. Unit tests (a fake
key-value store) cover order, idempotency, ignored types and cursor resume without Docker.

## Consequences
- Two new runtime dependencies: `kafkajs@2.2.4`, `ioredis@5.8.2` (audited by `make ci`).
- A second consumer on the same topic would build any other projection without touching the write side.
- Not done: consumer-group scaling (single partition), schema registry, a Redis read path wired
  into the REST handlers (the REST read model stays in-process by ADR-0015).
