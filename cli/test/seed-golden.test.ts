// Golden rebuild (SPEC §9): on the KataJam seed, rebuilding every projection from position 0 gives
// the same views as folding the log one event at a time, and the full rebuild stays under 5 s.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createReadModel, PROJECTIONS } from "#projections/read-model.ts";
import { digestOf, rebuild } from "../commands.ts";
import { openCliStore, type CliStore } from "../store.ts";

let seeded: CliStore;
beforeAll(async () => {
  seeded = await openCliStore({ seed: true, port: 21821 });
}, 120_000);
afterAll(async () => {
  await seeded?.close();
});

describe("seed golden rebuild", () => {
  it("rebuild equals the incremental projection for every projection", async () => {
    const events = await seeded.store.readAll(0);
    expect(events.length).toBeGreaterThan(1000);
    const incremental = createReadModel();
    for (const e of events) incremental.apply([e]);
    const started = performance.now();
    for (const p of PROJECTIONS) {
      const r = await rebuild(seeded.store, p);
      expect(r.position).toBe(events.at(-1)!.globalPosition);
      expect(r.digest, p).toBe(digestOf(incremental, p));
    }
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});
