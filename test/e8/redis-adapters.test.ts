// E8 unit tests with an in-memory key-value fake; the real Redis/Redpanda run is
// test/integration/redpanda-redis.test.ts (E8_INTEGRATION=1, Docker phase).
import { describe, expect, it } from "vitest";
import { LogDispatcher } from "#adapters/notifications/dispatcher.ts";
import { KafkaNotifier } from "#adapters/kafka/kafka-notifier.ts";
import { RedisCursor } from "#adapters/redis/durable-cursor.ts";
import {
  LeaderboardProjection,
  resetLeaderboard,
  seqOf,
  type KeyValue,
} from "#adapters/redis/leaderboard-projection.ts";

class FakeKv implements KeyValue {
  strings = new Map<string, string>();
  hashes = new Map<string, Map<string, string>>();
  sets = new Map<string, Set<string>>();
  async get(k: string) {
    return this.strings.get(k) ?? null;
  }
  async set(k: string, v: string) {
    this.strings.set(k, v);
  }
  async hset(k: string, f: string, v: string) {
    (this.hashes.get(k) ?? this.hashes.set(k, new Map()).get(k)!).set(f, v);
  }
  async hget(k: string, f: string) {
    return this.hashes.get(k)?.get(f) ?? null;
  }
  async hgetall(k: string) {
    return Object.fromEntries(this.hashes.get(k) ?? []);
  }
  async sadd(k: string, m: string) {
    (this.sets.get(k) ?? this.sets.set(k, new Set()).get(k)!).add(m);
  }
  async srem(k: string, m: string) {
    this.sets.get(k)?.delete(m);
  }
  async scard(k: string) {
    return this.sets.get(k)?.size ?? 0;
  }
}

const ev = (
  seq: number,
  type: string,
  data: Record<string, string>,
  time = "2026-01-01T00:00:00Z",
) => ({
  id: `evt_${String(seq).padStart(6, "0")}`,
  type: `dev.katajam.${type}.v1`,
  time,
  subject: "x",
  data,
});

const feed = [
  ev(1, "teams.TeamFormed", { teamId: "t1", name: "Alpha" }),
  ev(2, "teams.TeamFormed", { teamId: "t2", name: "Beta" }),
  ev(
    3,
    "submissions.SubmissionCreated",
    { submissionId: "s1", teamId: "t1", jamSlug: "j" },
    "2026-01-01T01:00:00Z",
  ),
  ev(
    4,
    "submissions.SubmissionCreated",
    { submissionId: "s2", teamId: "t2", jamSlug: "j" },
    "2026-01-01T00:30:00Z",
  ),
  ev(5, "evaluation.RatingCast", { submissionId: "s1", raterId: "r1" }),
  ev(6, "evaluation.RatingCast", { submissionId: "s1", raterId: "r2" }),
  ev(7, "evaluation.RatingCast", { submissionId: "s2", raterId: "r1" }),
  ev(8, "evaluation.RatingCast", { submissionId: "s1", raterId: "r1" }), // replaced: same rater
  ev(9, "evaluation.RatingWithdrawn", { submissionId: "s1", raterId: "r2" }),
];

describe("LeaderboardProjection", () => {
  it("folds the feed into the live leaderboard order (ratings desc, then creation)", async () => {
    const p = new LeaderboardProjection(new FakeKv());
    for (const e of feed.slice(0, 8)) expect(await p.apply(e)).toBe(true);
    expect(await p.leaderboard("j")).toEqual([
      { submissionId: "s1", teamId: "t1", teamName: "Alpha", ratingsCount: 2 },
      { submissionId: "s2", teamId: "t2", teamName: "Beta", ratingsCount: 1 },
    ]);
    await p.apply(feed[8]!);
    // a withdrawn rating drops s1 to one rating; the earlier submission (s2) now ranks first
    expect((await p.leaderboard("j")).map((x) => x.submissionId)).toEqual(["s2", "s1"]);
    expect(await p.applied()).toBe(9);
  });

  it("is idempotent: redelivered events change nothing", async () => {
    const p = new LeaderboardProjection(new FakeKv());
    for (const e of feed) await p.apply(e);
    const before = await p.leaderboard("j");
    for (const e of feed) expect(await p.apply(e)).toBe(false);
    expect(await p.leaderboard("j")).toEqual(before);
  });

  it("ignores event types it does not project and an unknown jam is empty", async () => {
    const p = new LeaderboardProjection(new FakeKv());
    await p.apply(ev(1, "jams.JamPhaseChanged", { jamId: "j" }));
    expect(await p.applied()).toBe(1);
    expect(await p.leaderboard("none")).toEqual([]);
    expect(seqOf({ id: "evt_000042" })).toBe(42);
  });
});

describe("RedisCursor and the dispatcher", () => {
  it("resumes after the last delivered event across a restart (at least once)", async () => {
    const kv = new FakeKv();
    const log = {
      events: async (after: number) =>
        feed.filter((e) => seqOf(e) > after).map((e) => ({ seq: seqOf(e), event: e })),
    };
    const seen: number[] = [];
    let failAt = 6;
    const notifier = {
      notify: async (e: Record<string, unknown>) => {
        if (seqOf(e as { id: string }) === failAt) throw new Error("broker down");
        seen.push(seqOf(e as { id: string }));
      },
    };
    const first = new LogDispatcher(
      log,
      [notifier],
      (await new RedisCursor(kv).load()) ?? 0,
      new RedisCursor(kv),
    );
    await expect(first.dispatch()).rejects.toThrow("broker down");
    expect(await new RedisCursor(kv).load()).toBe(5);
    failAt = -1;
    // new process: loads the durable cursor and retries event 6, never replays 1-5
    const second = new LogDispatcher(
      log,
      [notifier],
      (await new RedisCursor(kv).load()) ?? 0,
      new RedisCursor(kv),
    );
    await second.dispatch();
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(await new RedisCursor(kv).load()).toBe(9);
  });

  it("rewind persists the cursor so a restart after a reset does not skip new events", async () => {
    const kv = new FakeKv();
    const cursor = new RedisCursor(kv);
    await cursor.save(9);
    const d = new LogDispatcher({ events: async () => [] }, [], 9, cursor);
    await d.rewind(0);
    expect(await cursor.load()).toBe(0);
  });

  it("resetLeaderboard drops the whole projection so a restarted seq applies again", async () => {
    const kv = new FakeKv();
    const p = new LeaderboardProjection(kv);
    for (const e of feed) await p.apply(e);
    expect(await p.applied()).toBeGreaterThan(0);
    await resetLeaderboard({
      keys: async () => [...kv.strings.keys(), ...kv.hashes.keys(), ...kv.sets.keys()],
      del: async (...ks: string[]) => {
        for (const k of ks) {
          kv.strings.delete(k);
          kv.hashes.delete(k);
          kv.sets.delete(k);
        }
      },
    });
    expect(await p.applied()).toBe(0);
    expect(await p.apply(feed[0]!)).toBe(true);
  });

  it("load is null before the first save", async () => {
    expect(await new RedisCursor(new FakeKv()).load()).toBeNull();
  });
});

describe("KafkaNotifier", () => {
  it("sends the CloudEvent keyed by subject with id and type headers", async () => {
    const sent: unknown[] = [];
    await new KafkaNotifier({ send: async (r) => void sent.push(r) }, "t").notify(feed[0]!);
    expect(sent).toEqual([
      {
        topic: "t",
        messages: [
          {
            key: "x",
            value: JSON.stringify(feed[0]),
            headers: { ce_id: "evt_000001", ce_type: "dev.katajam.teams.TeamFormed.v1" },
          },
        ],
      },
    ]);
  });
});
