// Contract suite: every EventStore adapter must pass the same behaviour (SPEC §4).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConcurrencyError, type EventStore, type NewEvent } from "#eventstore/event-store.ts";
import { MemoryEventStore } from "#eventstore/memory-event-store.ts";
import { openPgliteEventStore } from "#adapters/pg/pg-event-store.ts";
import { openPostgresTestStore, postgresTestConfig } from "../../../test/support/postgres.ts";

const T = "2027-03-01T12:00:00.000Z";
const ev = (type: string, data: Record<string, unknown> = {}): NewEvent => ({ type, data });

type Open = () => Promise<{ store: EventStore; close: () => Promise<void> }>;
const adapters: [string, Open][] = [
  ["memory", async () => ({ store: new MemoryEventStore(), close: async () => {} })],
  ["pglite", () => openPgliteEventStore()],
  // docker-phase D1: PostgreSQL 17 through the app role, when KATA_PG_TEST_URL is set
  ...(postgresTestConfig() ? [["postgres", openPostgresTestStore] as [string, Open]] : []),
];

describe.each(adapters)("EventStore contract (%s)", (_name, open) => {
  let store: EventStore;
  let close: () => Promise<void>;

  beforeEach(async () => {
    ({ store, close } = await open());
  });
  afterEach(async () => close());

  it("appends to a new stream with expected version 0 and numbers versions from 1", async () => {
    const stored = await store.append("jam-1", 0, [ev("A", { n: 1 }), ev("B", { n: 2 })], {
      recordedAt: T,
    });
    expect(stored.map((e) => [e.streamVersion, e.globalPosition, e.type])).toEqual([
      [1, 1, "A"],
      [2, 2, "B"],
    ]);
    expect(stored[0]).toMatchObject({ streamId: "jam-1", schemaVersion: 1, recordedAt: T });
    expect(await store.streamVersion("jam-1")).toBe(2);
    expect(await store.streamVersion("jam-404")).toBe(0);
  });

  it("rejects an append whose expected version is stale", async () => {
    await store.append("jam-1", 0, [ev("A")]);
    await expect(store.append("jam-1", 0, [ev("B")])).rejects.toBeInstanceOf(ConcurrencyError);
    await expect(store.append("jam-1", 5, [ev("B")])).rejects.toMatchObject({
      streamId: "jam-1",
      expectedVersion: 5,
      actualVersion: 1,
    });
    expect((await store.readStream("jam-1")).length).toBe(1);
  });

  it("reads a stream in version order from a given version", async () => {
    await store.append("jam-1", 0, [ev("A"), ev("B"), ev("C")]);
    await store.append("team-1", 0, [ev("X")]);
    expect((await store.readStream("jam-1", 2)).map((e) => e.type)).toEqual(["B", "C"]);
    expect(await store.readStream("nope")).toEqual([]);
  });

  it("reads all events after a global position, with a limit", async () => {
    await store.append("jam-1", 0, [ev("A")]);
    await store.append("team-1", 0, [ev("X")]);
    await store.append("jam-1", 1, [ev("B")]);
    expect((await store.readAll(1)).map((e) => e.type)).toEqual(["X", "B"]);
    expect((await store.readAll(0, 2)).map((e) => e.globalPosition)).toEqual([1, 2]);
    expect(await store.headPosition()).toBe(3);
  });

  it("appends several streams atomically: one stale stream rejects the whole batch", async () => {
    await store.append("jam-1", 0, [ev("A")]);
    await expect(
      store.appendBatch([
        { streamId: "team-1", expectedVersion: 0, events: [ev("X")] },
        { streamId: "jam-1", expectedVersion: 0, events: [ev("B")] },
      ]),
    ).rejects.toBeInstanceOf(ConcurrencyError);
    expect(await store.headPosition()).toBe(1);
    const ok = await store.appendBatch([
      { streamId: "team-1", expectedVersion: 0, events: [ev("X")] },
      { streamId: "jam-1", expectedVersion: 1, events: [ev("B")] },
    ]);
    expect(ok.map((e) => e.globalPosition)).toEqual([2, 3]);
  });

  it("keeps metadata and schema version", async () => {
    await store.append("jam-1", 0, [
      { type: "A", schemaVersion: 2, data: { a: 1 }, metadata: { commandId: "c1", actor: "u1" } },
    ]);
    const [e] = await store.readStream("jam-1");
    expect(e).toMatchObject({ schemaVersion: 2, data: { a: 1 }, metadata: { commandId: "c1" } });
  });

  it("notifies subscribers after commit, in global order", async () => {
    const seen: number[] = [];
    const off = store.subscribe((events) => seen.push(...events.map((e) => e.globalPosition)));
    await store.append("jam-1", 0, [ev("A"), ev("B")]);
    await expect(store.append("jam-1", 0, [ev("C")])).rejects.toThrow();
    off();
    await store.append("jam-1", 2, [ev("C")]);
    expect(seen).toEqual([1, 2]);
  });

  it("50 concurrent appends at the same version: exactly one wins", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, (_, i) => store.append("jam-1", 0, [ev("A", { i })])),
    );
    const won = results.filter((r) => r.status === "fulfilled");
    const lost = results.filter(
      (r) => r.status === "rejected" && r.reason instanceof ConcurrencyError,
    );
    expect(won.length).toBe(1);
    expect(lost.length).toBe(49);
    expect(await store.streamVersion("jam-1")).toBe(1);
  });

  it("stores disposable snapshots; deleting them loses nothing", async () => {
    await store.append("jam-1", 0, [ev("A"), ev("B")]);
    expect(await store.loadSnapshot("jam-1")).toBeNull();
    await store.saveSnapshot({
      streamId: "jam-1",
      streamVersion: 2,
      snapshotVersion: 1,
      state: { n: 2 },
    });
    expect(await store.loadSnapshot("jam-1")).toEqual({
      streamId: "jam-1",
      streamVersion: 2,
      snapshotVersion: 1,
      state: { n: 2 },
    });
    await store.deleteSnapshots();
    expect(await store.loadSnapshot("jam-1")).toBeNull();
    expect((await store.readStream("jam-1")).length).toBe(2);
  });
});

describe("PGlite event table is insert-only", () => {
  it("raises on UPDATE and DELETE", async () => {
    const { store, close, raw } = await openPgliteEventStore();
    await store.append("jam-1", 0, [ev("A")]);
    await expect(raw("update events set type = 'Z'")).rejects.toThrow(/insert-only/);
    await expect(raw("delete from events")).rejects.toThrow(/insert-only/);
    await close();
  });
});
