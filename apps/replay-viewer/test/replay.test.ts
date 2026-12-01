// Replay viewer (SPEC §2, ADR-0003): the KataJam seed NDJSON is replayed in the browser through the
// same deciders, write index and projections the server runs, over an in-memory event store. The
// time slider reads the leaderboard as it stood at an instant (the asOf extension, ADR-0007).
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { replaySeed, type Replay } from "../src/replay.ts";

const SEED = readFileSync("contract/katajam-spec/seed/snapshot/katajam-seed-v1.ndjson", "utf8");
const records = SEED.trim()
  .split("\n")
  .map((l) => JSON.parse(l) as Record<string, unknown>);
const meta = records[0] as { finalClock: string; expectedFingerprint: unknown };
const RESULTS_JAM = "winter-echoes-2027";

describe("replay of the KataJam seed through the same deciders", () => {
  let r: Replay;
  beforeAll(async () => {
    r = await replaySeed(SEED);
  }, 120_000);

  it("reaches the fingerprint the seed expects (counts and checksums)", async () => {
    expect(await r.fingerprint()).toEqual(meta.expectedFingerprint);
  });

  it("rejects exactly the records the seed marks as rejected, with their codes", () => {
    const expected = records
      .filter((x) => x.expect === "rejected")
      .map((x) => ({ ref: x.ref, code: x.expectCode }));
    expect(expected).toHaveLength(49);
    expect(r.rejections).toEqual(expected);
  });

  it("lists the three jams and spans the seed clock", () => {
    expect(r.jams.map((j) => j.slug).sort()).toEqual([
      "handmade-spring-2027",
      "tiny-worlds-2027",
      RESULTS_JAM,
    ]);
    expect(r.jams.find((j) => j.slug === RESULTS_JAM)!.title).toBe("Winter Echoes Jam 2027");
    expect(r.from).toBe("2027-03-01T12:00:00Z");
    expect(r.to).toBe(meta.finalClock);
    expect(r.events).toBeGreaterThan(3000);
  });

  it("slides from an empty provisional board to the published final sheet", async () => {
    const start = await r.leaderboardAt(RESULTS_JAM, r.from);
    expect(start).toMatchObject({ jamSlug: RESULTS_JAM, status: "provisional", entries: [] });

    const mid = await r.leaderboardAt(RESULTS_JAM, "2027-03-07T00:00:00Z");
    expect(mid.status).toBe("provisional");
    expect(mid.entries.length).toBeGreaterThan(0);
    expect(mid.asOf).toBe("2027-03-07T00:00:00Z");

    const end = await r.leaderboardAt(RESULTS_JAM, r.to);
    expect(end.status).toBe("final");
    const live = await r.leaderboard(RESULTS_JAM);
    expect(live.status).toBe("final");
    expect(end.entries).toEqual(live.entries);
    expect(end.entries[0]).toMatchObject({ rank: 1, ranked: true });
  });

  it("counts more ratings as the slider moves forward", async () => {
    const total = async (at: string) =>
      (await r.leaderboardAt(RESULTS_JAM, at)).entries.reduce((n, e) => n + e.ratingsCount, 0);
    const a = await total("2027-03-06T06:00:00Z");
    const b = await total("2027-03-07T06:00:00Z");
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
  });

  it("refuses an instant that is not ISO-8601", async () => {
    await expect(r.leaderboardAt(RESULTS_JAM, "yesterday")).rejects.toMatchObject({
      code: "validation-failed",
      pointer: "/asOf",
    });
  });
});
