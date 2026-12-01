// Upcasting (SPEC §7, CS1 prerequisite): `RatingCast` v2 stores scores as an ordered list of
// `{ key, value }`. A pure upcaster lifts v1 events (scores as a record) on every read, so the frozen
// v1 corpus in test/fixtures/ still loads, folds and scores exactly as it did when it was written.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { castRating } from "#domain/ballot.ts";
import { CURRENT_SCHEMA, upcast } from "#domain/upcasting.ts";
import type { StoredEvent } from "#eventstore/event-store.ts";
import { MemoryEventStore } from "#eventstore/memory-event-store.ts";
import { upcastingStore } from "#eventstore/upcasting-store.ts";
import { createReadModel } from "#projections/read-model.ts";
import { createServer } from "../../apps/server/main.ts";

const CORPUS = join(import.meta.dirname, "..", "fixtures", "ratingcast-v1.events.jsonl");
const raw = readFileSync(CORPUS, "utf8").replace(/\r\n/g, "\n");
const corpus = raw
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l) as StoredEvent);

const AMBER = "sub_ae5a34721e9b";
const BASALT = "sub_57b19b38fa2b";

const v1Rating = corpus.find((e) => e.type === "RatingCast")!;

async function load(events: StoredEvent[]): Promise<MemoryEventStore> {
  const store = new MemoryEventStore();
  for (const e of events) {
    await store.append(
      e.streamId,
      e.streamVersion - 1,
      [{ type: e.type, schemaVersion: e.schemaVersion, data: e.data, metadata: e.metadata }],
      { recordedAt: e.recordedAt },
    );
  }
  return store;
}

describe("frozen v1 corpus", () => {
  it("is byte-for-byte the corpus written by the v1 code", () => {
    expect(createHash("sha256").update(raw).digest("hex")).toBe(
      "83ebb11549135beebb8dc47a692c854bbd89bf1870caaea864d3f72d697e3133",
    );
    expect(corpus).toHaveLength(24);
    expect(corpus.every((e) => e.schemaVersion === 1)).toBe(true);
    expect(corpus.filter((e) => e.type === "RatingCast")).toHaveLength(5);
  });
});

describe("upcast (pure)", () => {
  it("lifts a v1 RatingCast to v2 with scores ordered by key", () => {
    const before = structuredClone(v1Rating);
    const up = upcast(v1Rating);
    expect(up.schemaVersion).toBe(2);
    expect(up.data).toEqual({
      ...v1Rating.data,
      scores: [
        { key: "art", value: 3 },
        { key: "fun", value: 5 },
      ],
    });
    expect(up.globalPosition).toBe(v1Rating.globalPosition);
    expect(up.recordedAt).toBe(v1Rating.recordedAt);
    expect(v1Rating).toEqual(before);
  });

  it("leaves current events untouched and is idempotent", () => {
    const up = upcast(v1Rating);
    expect(upcast(up)).toEqual(up);
    const jam = corpus.find((e) => e.type === "JamScheduled")!;
    expect(upcast(jam)).toBe(jam);
  });

  it("refuses a version newer than the code knows", () => {
    expect(() => upcast({ ...v1Rating, schemaVersion: 3 })).toThrow(/RatingCast.*3/);
  });

  it("declares RatingCast at schema version 2", () => {
    expect(CURRENT_SCHEMA.RatingCast).toBe(2);
  });
});

describe("upcastingStore", () => {
  it("serves v2 on readStream, readAll and to subscribers, while the raw log stays v1", async () => {
    const inner = await load(corpus);
    const store = upcastingStore(inner, upcast);
    const stream = await store.readStream(v1Rating.streamId);
    expect(stream[0]!.schemaVersion).toBe(2);
    const all = await store.readAll(0);
    expect(all.filter((e) => e.type === "RatingCast").every((e) => e.schemaVersion === 2)).toBe(
      true,
    );
    expect((await inner.readStream(v1Rating.streamId))[0]!.schemaVersion).toBe(1);

    const seen: StoredEvent[] = [];
    const off = store.subscribe((events) => seen.push(...events));
    await inner.append(v1Rating.streamId, stream.length, [
      { type: "RatingCast", schemaVersion: 1, data: v1Rating.data, metadata: {} },
    ]);
    off();
    expect(seen.map((e) => e.schemaVersion)).toEqual([2]);
  });

  it("folds the corpus into the projections with the v1 scores", async () => {
    const store = upcastingStore(await load(corpus), upcast);
    const rm = createReadModel();
    rm.apply(await store.readAll(0));
    expect(rm.ratingsOf(AMBER).map((r) => r.scores)).toEqual(
      expect.arrayContaining([
        { fun: 5, art: 3 },
        { fun: 4, art: 4 },
      ]),
    );
  });
});

describe("castRating", () => {
  it("emits RatingCast v2 data: scores as an ordered key/value list", () => {
    type Args = Parameters<typeof castRating>;
    const jam = {
      slug: "j",
      phase: "judging",
      criteria: [
        { key: "fun", name: "Fun", weight: 2 },
        { key: "art", name: "Art", weight: 1 },
      ],
      judgeWeights: { staff: 2, guest: 1 },
    } as unknown as Args[3];
    const sub = { id: "sub_x", aiDeclaration: { used: false } } as unknown as Args[1];
    const team = { everMembers: [] } as unknown as Args[2];
    const { events } = castRating(
      {
        actor: { id: "usr_p", role: "participant" } as Args[0]["actor"],
        scores: { fun: 4, art: 2 },
        now: Temporal.Instant.from("2027-03-05T00:00:00Z"),
      },
      sub,
      team,
      jam,
      { rating: null, conflict: null },
    );
    expect(events[0]!.event.data.scores).toEqual([
      { key: "art", value: 2 },
      { key: "fun", value: 4 },
    ]);
  });
});

describe("server over the frozen corpus", () => {
  const PORT = 21815;
  const BASE = `http://127.0.0.1:${PORT}`;
  let server: Awaited<ReturnType<typeof createServer>>;
  beforeAll(async () => {
    server = await createServer({ testMode: true, store: "memory" });
    await server.listen(PORT);
    await fetch(`${BASE}/__test__/reset`, { method: "POST" });
    const store = server.eventStore();
    for (const e of corpus) {
      await store.append(
        e.streamId,
        e.streamVersion - 1,
        [{ type: e.type, schemaVersion: e.schemaVersion, data: e.data, metadata: e.metadata }],
        { recordedAt: e.recordedAt },
      );
    }
    await fetch(`${BASE}/__test__/clock`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ now: "2027-03-09T00:00:00Z" }),
    });
  }, 60_000);
  afterAll(async () => {
    await server?.close();
  });

  it("publishes the same final results the v1 code computed", async () => {
    const res = await fetch(`${BASE}/api/v1/jams/v1-jam/leaderboard`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      entries: {
        submissionId: string;
        ratingsCount: number;
        weightedVotes: number;
        rawScore: number;
        criteria: Record<string, number>;
      }[];
    };
    expect(body.status).toBe("final");
    const by = Object.fromEntries(body.entries.map((e) => [e.submissionId, e]));
    expect(by[AMBER]).toMatchObject({
      ratingsCount: 2,
      weightedVotes: 3,
      rawScore: 4.2222,
      criteria: { fun: 4.6667, art: 3.3333 },
    });
    expect(by[BASALT]).toMatchObject({
      ratingsCount: 2,
      weightedVotes: 3,
      rawScore: 3.1111,
      criteria: { fun: 2.6667, art: 4 },
    });
  });

  it("stores new events at their current schema version", async () => {
    const results = (await server.eventStore().readAll(0)).filter(
      (e) => e.type === "ResultsPublished",
    );
    expect(results.length).toBeGreaterThan(0);
    expect(
      (await server.eventStore().readAll(0))
        .filter((e) => e.type === "RatingCast")
        .every((e) => e.schemaVersion === 1),
    ).toBe(true);
  });
});
