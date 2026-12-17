// Synthetic volume (SPEC §11): the seed log replicated into independent copies, and the effect of
// a snapshot on loading one long stream. The 1 M-event run itself is `node scripts/volume.ts`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StoredEvent } from "#eventstore/event-store.ts";
import { MemoryEventStore } from "#eventstore/memory-event-store.ts";
import { openCliStore, type CliStore } from "../../cli/store.ts";
import { rebuild } from "../../cli/commands.ts";
import { replicate, snapshotEffect } from "../../scripts/lib/volume.ts";

let seed: CliStore;
let base: StoredEvent[];

beforeAll(async () => {
  seed = await openCliStore({ seed: true, port: 21832 });
  base = await seed.store.readAll(0, Number.MAX_SAFE_INTEGER);
}, 60_000);
afterAll(() => seed.close());

describe("replicate", () => {
  it("emits copies x base events numbered 1..n with stream versions kept", () => {
    const out = replicate(base, 3);
    expect(out).toHaveLength(3 * base.length);
    expect(out.map((e) => e.globalPosition)).toEqual(out.map((_, i) => i + 1));
    expect(out.slice(base.length).map((e) => e.streamVersion)).toEqual(
      [...base, ...base].map((e) => e.streamVersion),
    );
  });

  it("gives every copy its own streams, ids and jam slugs", () => {
    const out = replicate(base, 3);
    const baseStreams = new Set(base.map((e) => e.streamId));
    expect(new Set(out.map((e) => e.streamId)).size).toBe(3 * baseStreams.size);
    const text = JSON.stringify(out);
    for (const e of base.slice(0, 50)) expect(text).not.toContain(`"${e.streamId}"`);
  });

  it("folds into a read model with one set of jams per copy", async () => {
    const one = await rebuild(MemoryEventStore.from(base), "jam_view");
    const two = await rebuild(MemoryEventStore.from(replicate(base, 2)), "jam_view");
    expect(two.events).toBe(2 * one.events);
    expect(two.digest).not.toBe(one.digest);
    const store = MemoryEventStore.from(replicate(base, 2));
    const { createReadModel } = await import("#projections/read-model.ts");
    const rm = createReadModel();
    rm.apply(await store.readAll(0, Number.MAX_SAFE_INTEGER));
    const jams = new Set(base.filter((e) => e.type === "JamScheduled").map((e) => e.streamId));
    expect(rm.jams()).toHaveLength(2 * jams.size);
  }, 60_000);
});

describe("snapshotEffect", () => {
  it("loads a long stream from a snapshot to the same state as the full fold", async () => {
    const r = await snapshotEffect(new MemoryEventStore(), 1_000, 100);
    expect(r.streamEvents).toBe(1_000);
    expect(r.every).toBe(100);
    expect(r.snapshotVersion).toBe(1_000);
    expect(r.tailEvents).toBe(0);
    expect(r.equal).toBe(true);
    expect(r.fullFoldMs).toBeGreaterThanOrEqual(0);
    expect(r.snapshotFoldMs).toBeGreaterThanOrEqual(0);
  });

  it("folds only the events after the last snapshot", async () => {
    const r = await snapshotEffect(new MemoryEventStore(), 1_050, 100);
    expect(r.snapshotVersion).toBe(1_000);
    expect(r.tailEvents).toBe(50);
    expect(r.equal).toBe(true);
  });

  it("ignores key order, as a jsonb snapshot column returns it (E122)", async () => {
    // PostgreSQL jsonb hands objects back with their keys reordered; the state is still the same.
    const sortKeys = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(sortKeys)
        : v && typeof v === "object"
          ? Object.fromEntries(
              Object.entries(v)
                .sort(([a], [b]) => b.localeCompare(a))
                .map(([k, x]) => [k, sortKeys(x)]),
            )
          : v;
    const store = new MemoryEventStore();
    const load = store.loadSnapshot.bind(store);
    store.loadSnapshot = async (id) => {
      const s = await load(id);
      return s && { ...s, state: sortKeys(s.state) as typeof s.state };
    };
    const r = await snapshotEffect(store, 1_050, 100);
    expect(r.equal).toBe(true);
  });
});
