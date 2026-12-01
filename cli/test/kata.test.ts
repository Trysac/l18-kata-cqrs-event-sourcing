// CLI (SPEC §2, S1): es:rebuild, es:replay and es:inspect read the event log through the EventStore
// port, never through the server; output is one JSON document on stdout, errors exit non-zero.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MemoryEventStore } from "#eventstore/memory-event-store.ts";
import type { EventStore } from "#eventstore/event-store.ts";
import { createUseCases } from "#application/usecases.ts";
import { TestableClock } from "#shared/time.ts";
import { copyLog, inspect, rebuild, replay } from "../commands.ts";
import { run } from "../kata.ts";
import { openCliStore } from "../store.ts";

const SCHEDULE = {
  startsAt: "2027-03-01T10:00:00Z",
  submissionDeadline: "2027-03-03T10:00:00Z",
  judgingEndsAt: "2027-03-05T10:00:00Z",
};
const jam = (slug: string) => ({
  slug,
  title: `Jam ${slug}`,
  theme: "Echoes",
  timeZone: "Europe/Madrid",
  criteria: [{ key: "fun", name: "Fun", weight: 1 }],
  schedule: SCHEDULE,
});

/** Two jams: spring (scheduled, then opened for registration) and autumn (created last). */
async function history(): Promise<{ store: MemoryEventStore; springCreatedAt: number }> {
  const store = new MemoryEventStore();
  let n = 0;
  const uc = createUseCases({
    store,
    clock: new TestableClock("2027-02-20T09:00:00Z"),
    ids: { next: (prefix) => `${prefix}_${String(++n).padStart(4, "0")}` },
    secrets: { generate: () => "s".repeat(64) },
    cover: () => null,
  });
  await uc.start();
  const org = await uc.demoUser({}, "organizer", "olga");
  await uc.createJam({}, org, jam("spring"));
  await uc.transition({}, org, "spring", "registration");
  const springCreatedAt = await store.headPosition();
  await uc.createJam({}, org, jam("autumn"));
  uc.close();
  return { store, springCreatedAt };
}

const capture = () => {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l) }, out, err };
};
const memoryOpener = (store: EventStore) => async () => ({ store, close: async () => undefined });

describe("es:inspect", () => {
  it("lists a stream's events in version order with position, type and data", async () => {
    const { store } = await history();
    const all = await store.readAll(0);
    const jamStream = all.find((e) => e.type === "JamScheduled")!.streamId;
    const r = await inspect(store, jamStream);
    expect(r.streamId).toBe(jamStream);
    expect(r.version).toBe(r.events.length);
    expect(r.events.map((e) => e.version)).toEqual(r.events.map((_, i) => i + 1));
    expect(r.events[0]).toMatchObject({ type: "JamScheduled", schemaVersion: 1 });
    expect(r.events[0]!.position).toBeGreaterThan(0);
    expect(r.events[0]!.data).toMatchObject({ slug: "spring" });
    expect(typeof r.events[0]!.recordedAt).toBe("string");
  });

  it("reports an unknown stream as an error", async () => {
    const { store } = await history();
    await expect(inspect(store, "nope")).rejects.toThrow(/unknown stream/);
  });
});

describe("es:rebuild", () => {
  it("rebuilds one projection from position zero up to the head", async () => {
    const { store } = await history();
    const head = await store.headPosition();
    const r = await rebuild(store, "jam_view");
    expect(r).toMatchObject({ projection: "jam_view", events: head, position: head });
    expect(r.checkpoint).toBeGreaterThan(0);
    expect(r.checkpoint).toBeLessThanOrEqual(head);
    expect(r.ms).toBeGreaterThanOrEqual(0);
    expect(r.digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is deterministic: rebuilding twice gives the same digest", async () => {
    const { store } = await history();
    const a = await rebuild(store, "audit_timeline");
    const b = await rebuild(store, "audit_timeline");
    expect(a.digest).toBe(b.digest);
  });

  it("rejects an unknown projection", async () => {
    const { store } = await history();
    await expect(rebuild(store, "nope")).rejects.toThrow(/unknown projection/);
  });
});

describe("es:replay", () => {
  it("folds the log up to a position and shows the state at that point", async () => {
    const { store, springCreatedAt } = await history();
    const past = await replay(store, springCreatedAt);
    expect(past.position).toBe(springCreatedAt);
    expect(past.jams).toEqual([
      { slug: "spring", phase: "registration", teams: 0, submissions: 0 },
    ]);
    const now = await replay(store, Number.MAX_SAFE_INTEGER);
    expect(now.position).toBe(await store.headPosition());
    expect(now.jams.map((j) => j.slug).sort()).toEqual(["autumn", "spring"]);
  });

  it("rejects a negative position", async () => {
    const { store } = await history();
    await expect(replay(store, -1)).rejects.toThrow(/position/);
  });
});

describe("copyLog", () => {
  it("copies every event in global order, keeping streams, versions and recordedAt", async () => {
    const { store } = await history();
    const target = new MemoryEventStore();
    const copied = await copyLog(store, target);
    const [a, b] = [await store.readAll(0), await target.readAll(0)];
    expect(copied).toBe(a.length);
    expect(
      b.map((e) => [e.globalPosition, e.streamId, e.streamVersion, e.type, e.recordedAt]),
    ).toEqual(a.map((e) => [e.globalPosition, e.streamId, e.streamVersion, e.type, e.recordedAt]));
  });
});

describe("kata CLI entry", () => {
  it("prints one JSON document per command and exits 0", async () => {
    const { store } = await history();
    const open = memoryOpener(store);
    const c = capture();
    expect(await run(["es:rebuild", "leaderboard_live"], c.io, open)).toBe(0);
    expect(JSON.parse(c.out[0]!)).toMatchObject({ projection: "leaderboard_live" });
    const r = capture();
    expect(await run(["es:replay", "--to", "2"], r.io, open)).toBe(0);
    expect(JSON.parse(r.out[0]!)).toMatchObject({ position: 2 });
    const jamStream = (await store.readAll(0)).find((e) => e.type === "JamScheduled")!.streamId;
    const i = capture();
    expect(await run(["es:inspect", jamStream], i.io, open)).toBe(0);
    expect(JSON.parse(i.out[0]!)).toMatchObject({ streamId: jamStream });
  });

  it("exits 2 with usage on a missing or unknown command, 1 on a failing command", async () => {
    const { store } = await history();
    const open = memoryOpener(store);
    const none = capture();
    expect(await run([], none.io, open)).toBe(2);
    expect(none.err.join("\n")).toMatch(/usage/);
    const unknown = capture();
    expect(await run(["es:nope"], unknown.io, open)).toBe(2);
    const noArg = capture();
    expect(await run(["es:inspect"], noArg.io, open)).toBe(2);
    const badTo = capture();
    expect(await run(["es:replay", "--to", "x"], badTo.io, open)).toBe(2);
    const failing = capture();
    expect(await run(["es:rebuild", "nope"], failing.io, open)).toBe(1);
    expect(failing.err.join("\n")).toMatch(/unknown projection/);
  });
});

describe("CLI store", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

  it("persists a PGlite data directory between openings", { timeout: 60_000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), "l18-cli-"));
    dirs.push(dir);
    const { store: source } = await history();
    const first = await openCliStore({ data: dir });
    await copyLog(source, first.store);
    await first.close();
    const second = await openCliStore({ data: dir });
    expect(await second.store.headPosition()).toBe(await source.headPosition());
    await second.close();
  });

  it("refuses to copy into a store that is not empty", async () => {
    const { store } = await history();
    await expect(copyLog(store, store)).rejects.toThrow(/not empty/);
  });
});
