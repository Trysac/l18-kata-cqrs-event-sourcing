// Docker phase D6 probe (ADR-0024): how big and how fast a v8 boot snapshot of the in-memory state
// would be at the volume test's 1 M events. Builds the write index and the integration feed from
// the replicated seed log (plain JSON, as PostgreSQL returns it) and times v8 serialize/deserialize.
//   node --max-old-space-size=8192 scripts/snapshot-probe.ts [--copies 245]
import { deserialize, serialize } from "node:v8";
import { parseArgs } from "node:util";
import { WriteIndex } from "#application/write-index.ts";
import { toIntegration } from "#application/integration.ts";
import { openCliStore } from "../cli/store.ts";
import { replicate } from "./lib/volume.ts";

const { values } = parseArgs({ options: { copies: { type: "string", default: "245" } } });
const seed = await openCliStore({ seed: true, port: 21834 });
const base = await seed.store.readAll(0, Number.MAX_SAFE_INTEGER);
await seed.close();
const events = replicate(base, Number(values.copies));
console.log(`log: ${events.length} events`);

let t = performance.now();
const index = new WriteIndex();
index.apply(events);
console.log(`write index apply: ${Math.round(performance.now() - t)} ms`);
t = performance.now();
const feed: unknown[] = [];
for (const s of events) {
  const e = toIntegration(s, "evt_000001");
  if (e) feed.push(e);
}
console.log(`integration feed: ${feed.length} events in ${Math.round(performance.now() - t)} ms`);

const measure = (name: string, value: unknown) => {
  let t0 = performance.now();
  const bytes = serialize(value);
  const ser = performance.now() - t0;
  t0 = performance.now();
  deserialize(bytes);
  const de = performance.now() - t0;
  console.log(
    `${name}: ${(bytes.length / 2 ** 20).toFixed(1)} MB, serialize ${Math.round(ser)} ms, deserialize ${Math.round(de)} ms`,
  );
};
// the index's private stream versions are part of the state a snapshot must carry
measure("write index", {
  ...index,
  versions: (index as unknown as { versions: unknown }).versions,
});
measure("integration feed", feed);
