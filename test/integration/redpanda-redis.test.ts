// E8 integration (ADR-0021): real Redpanda and Redis, no mocks. Skipped unless E8_INTEGRATION=1
// (`make e8-integration` starts the compose stack under docker/ and sets the endpoints).
// Flow: seed through the real server -> dispatcher -> Redpanda topic -> consumer -> Redis
// projection; the Redis leaderboard must equal the in-process read model for every jam.
import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createReadModel } from "#projections/read-model.ts";
import { startProjectionConsumer } from "#adapters/kafka/connect.ts";
import { RedisCursor } from "#adapters/redis/durable-cursor.ts";
import { LeaderboardProjection } from "#adapters/redis/leaderboard-projection.ts";
import { createServer } from "../../apps/server/main.ts";
import { loadSeed } from "../../contract/katajam-spec/seed/load-via-api.ts";

const ON = process.env.E8_INTEGRATION === "1";
const BROKERS = process.env.E8_KAFKA ?? "127.0.0.1:19092";
const REDIS_URL = process.env.E8_REDIS ?? "redis://127.0.0.1:16379";

describe.skipIf(!ON)("Redpanda + Redis (real containers)", () => {
  const redis = new Redis(REDIS_URL);
  const run = randomUUID().slice(0, 8);
  let consumer: { close(): Promise<unknown> };
  let server: Awaited<ReturnType<typeof createServer>>;
  let projection: LeaderboardProjection;

  beforeAll(async () => {
    await redis.flushdb();
    projection = new LeaderboardProjection(redis);
    consumer = await startProjectionConsumer(BROKERS, projection, `e8-${run}`);
    server = await createServer({
      testMode: true,
      store: "memory",
      kafkaBrokers: BROKERS,
      redisUrl: REDIS_URL,
    });
    await server.listen(21830);
    const r = await loadSeed("http://127.0.0.1:21830", () => undefined);
    if (!r.ok) throw new Error("seed load failed");
  }, 180_000);

  afterAll(async () => {
    await consumer?.close();
    await server?.close();
    await redis.quit();
  });

  it("the Redis leaderboard equals the read model for every jam", async () => {
    const rm = createReadModel();
    for (;;) {
      const page = await server.eventStore().readAll(rm.position, 1000);
      if (page.length === 0) break;
      rm.apply(page);
    }
    const slugs = rm.jams().map((j) => j.slug);
    expect(slugs.length).toBeGreaterThan(0);
    // dispatcher and consumer are asynchronous: wait until the dispatch cursor stops moving
    // and the projection has applied exactly up to it
    const cursor = async () => Number(await redis.get("l18:dispatch:cursor:memory"));
    const deadline = Date.now() + 90_000;
    let stable = 0;
    let last = -1;
    while (stable < 3 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 300));
      const c = await cursor();
      stable = c === last && (await projection.applied()) === c ? stable + 1 : 0;
      last = c;
    }
    expect(last).toBeGreaterThan(100);
    expect(await projection.applied()).toBe(last);
    for (const slug of slugs) {
      expect(await projection.leaderboard(slug), slug).toEqual(rm.leaderboardLive(slug));
    }
  }, 120_000);

  it("the dispatcher cursor is durable in Redis across clients", async () => {
    const other = new Redis(REDIS_URL);
    expect(await new RedisCursor(other, "l18:dispatch:cursor:memory").load()).toBe(
      Number(await redis.get("l18:dispatch:cursor:memory")),
    );
    await other.quit();
  });
});
