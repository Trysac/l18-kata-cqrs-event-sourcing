// SPEC §11 volume test: the seed log replicated to about 1 M events in memory, then measured:
// projection rebuild (events/s), write-side boot replay (ADR-0015 revisit threshold: 5 s), heap,
// and the effect of a snapshot on loading one long stream (ADR-0005).
// Usage: node --max-old-space-size=8192 scripts/volume.ts [--copies 245] [--out evidence/volume/volume.json]
// Docker phase D4: --store postgres bulk-loads the same log into PostgreSQL 17 (KATA_PG_TEST_URL,
// owner role; the schema is re-created) and measures rebuild, boot and snapshots through the app
// role, the way the server reads it.
import { createHash, randomBytes } from "node:crypto";
import { cpus, totalmem, platform, release } from "node:os";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import type { EventStore } from "#eventstore/event-store.ts";
import { MemoryEventStore } from "#eventstore/memory-event-store.ts";
import { openPostgresEventStore } from "#adapters/pg/postgres.ts";
import { createUseCases } from "#application/usecases.ts";
import { KeyVault } from "#adapters/crypto/key-vault.ts";
import { coverSvg } from "#shared/cover.ts";
import { DEFAULT_TEST_CLOCK, TestableClock } from "#shared/time.ts";
import { openCliStore } from "../cli/store.ts";
import { rebuild } from "../cli/commands.ts";
import { bulkLoadPostgres, replicate, snapshotEffect } from "./lib/volume.ts";
import { resetPostgres } from "../test/support/postgres.ts";

const BOOT_THRESHOLD_MS = 5_000;
const root = join(import.meta.dirname, "..");
const { values } = parseArgs({
  options: {
    copies: { type: "string", default: "245" },
    out: { type: "string", default: "evidence/volume/volume.json" },
    "stream-length": { type: "string", default: "10000" },
    store: { type: "string", default: "memory" },
  },
});
const copies = Number(values.copies);
const heapMb = () => Math.round(process.memoryUsage().heapUsed / 2 ** 20);

const seed = await openCliStore({ seed: true, port: 21833 });
const base = await seed.store.readAll(0, Number.MAX_SAFE_INTEGER);
await seed.close();

const events = replicate(base, copies);
const onPostgres = values.store === "postgres";
let store: EventStore;
let snapshotStore: EventStore;
let load: { ms: number; batches: number } | null = null;
const closers: (() => Promise<unknown>)[] = [];
if (onPostgres) {
  const { owner, app } = await resetPostgres();
  load = await bulkLoadPostgres(owner, events);
  await owner.destroy();
  console.log(`postgres bulk load: ${load.ms} ms (${load.batches} batches)`);
  const pg = openPostgresEventStore(app);
  closers.push(pg.close);
  store = pg.store;
  snapshotStore = pg.store;
} else {
  store = MemoryEventStore.from(events);
  snapshotStore = new MemoryEventStore();
}
const streams = new Set(events.map((e) => e.streamId)).size;
console.log(
  `log: ${events.length} events, ${streams} streams (${copies} copies of ${base.length})`,
);

const rebuilt = await rebuild(store, "jam_view");
console.log(`rebuild: ${rebuilt.ms} ms`);

const t = performance.now();
const uc = createUseCases({
  store,
  vault: new KeyVault({ masterKey: randomBytes(32) }),
  clock: new TestableClock(DEFAULT_TEST_CLOCK),
  ids: { next: (prefix) => `${prefix}_${randomBytes(6).toString("hex")}` },
  secrets: { generate: () => randomBytes(32).toString("hex") },
  cover: coverSvg,
  hasher: { sha256Hex: (text) => createHash("sha256").update(text).digest("hex") },
});
await uc.start();
const bootMs = Math.round(performance.now() - t);
console.log(`boot replay: ${bootMs} ms (threshold ${BOOT_THRESHOLD_MS} ms)`);
const heapAfterBoot = heapMb();

const snap = await snapshotEffect(snapshotStore, Number(values["stream-length"]), 100);
console.log(
  `snapshot: full fold ${snap.fullFoldMs.toFixed(1)} ms, snapshot+tail ${snap.snapshotFoldMs.toFixed(1)} ms, equal ${snap.equal}`,
);

const result = {
  measuredAt: new Date().toISOString(),
  runner: {
    os: `${platform()} ${release()}`,
    cpu: cpus()[0]?.model.trim() ?? "unknown",
    vcpu: cpus().length,
    memoryGb: Math.round(totalmem() / 2 ** 30),
    node: process.version,
  },
  store: onPostgres ? "postgres (PostgreSQL 17, app role, docker-phase D4)" : "memory",
  log: { events: events.length, streams, copies, seedEvents: base.length },
  ...(load ? { bulkLoad: load } : {}),
  rebuild: {
    projection: "jam_view (the fold builds every projection; the digest covers jam_view)",
    ms: rebuilt.ms,
    eventsPerSecond: Math.round(rebuilt.events / (rebuilt.ms / 1000)),
    digest: rebuilt.digest,
  },
  boot: { ms: bootMs, thresholdMs: BOOT_THRESHOLD_MS, overThreshold: bootMs > BOOT_THRESHOLD_MS },
  heapMb: heapAfterBoot,
  snapshot: {
    ...snap,
    fullFoldMs: Number(snap.fullFoldMs.toFixed(2)),
    snapshotFoldMs: Number(snap.snapshotFoldMs.toFixed(2)),
    usedByHandlers: false,
  },
};
const out = join(root, values.out);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
console.log(`wrote ${values.out}`);
uc.close();
for (const close of closers) await close();
