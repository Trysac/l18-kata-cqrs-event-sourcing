// ADR-0024 probe: where the boot time goes at 1 M events on PostgreSQL 17. Splits the boot into
// reading the log (driver only, then through the upcasting and personal-data decorators) and the
// full `start()` (read + write index + published feed + read model).
//   node --max-old-space-size=8192 scripts/boot-probe.ts [--load] [--runs 2]
// --load re-creates the schema in KATA_PG_TEST_URL (owner role) and bulk-loads the replicated seed
// (245 copies, as scripts/volume.ts); without it the log already there is reused. Reads run as the
// owner: grants do not change the cost of a SELECT.
import { createHash, randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import type { EventStore } from "#eventstore/event-store.ts";
import { upcastingStore } from "#eventstore/upcasting-store.ts";
import { upcast } from "#domain/upcasting.ts";
import { PgEventStore } from "#adapters/pg/pg-event-store.ts";
import { postgresDb } from "#adapters/pg/postgres.ts";
import { KeyVault } from "#adapters/crypto/key-vault.ts";
import { createUseCases } from "#application/usecases.ts";
import { personalDataStore } from "#application/personal-data.ts";
import { coverSvg } from "#shared/cover.ts";
import { DEFAULT_TEST_CLOCK, TestableClock } from "#shared/time.ts";
import { openCliStore } from "../cli/store.ts";
import { bulkLoadPostgres, replicate } from "./lib/volume.ts";
import { postgresTestConfig, resetPostgres } from "../test/support/postgres.ts";

const { values } = parseArgs({
  options: {
    load: { type: "boolean", default: false },
    runs: { type: "string", default: "2" },
    copies: { type: "string", default: "245" },
    page: { type: "string", default: "1000" },
  },
});
const owner = postgresTestConfig();
if (!owner) throw new Error("KATA_PG_TEST_URL is not set");

if (values.load) {
  const seed = await openCliStore({ seed: true, port: 21834 });
  const base = await seed.store.readAll(0, Number.MAX_SAFE_INTEGER);
  await seed.close();
  const events = replicate(base, Number(values.copies));
  const { owner: db } = await resetPostgres();
  const load = await bulkLoadPostgres(db, events);
  await db.destroy();
  console.log(`bulk load: ${events.length} events in ${load.ms} ms`);
}

const db = postgresDb({ ...owner, max: 10 });
const raw = new PgEventStore(db);
const head = await raw.headPosition();
const vault = new KeyVault({ masterKey: randomBytes(32) });
const decorated = upcastingStore(personalDataStore(raw, vault), upcast);
const PAGE = Number(values.page);
const mb = () => Math.round(process.memoryUsage().heapUsed / 2 ** 20);

async function readAllPages(store: EventStore): Promise<number> {
  const t = performance.now();
  for (let after = 0; ;) {
    const batch = await store.readAll(after, PAGE);
    if (batch.length === 0) break;
    after = batch[batch.length - 1]!.globalPosition;
  }
  return Math.round(performance.now() - t);
}

console.log(`log head: ${head}`);
for (let run = 1; run <= Number(values.runs); run++) {
  const read = await readAllPages(raw);
  const readDecorated = await readAllPages(decorated);
  const t = performance.now();
  const uc = createUseCases({
    store: raw,
    vault,
    clock: new TestableClock(DEFAULT_TEST_CLOCK),
    ids: { next: (prefix) => `${prefix}_${randomBytes(6).toString("hex")}` },
    secrets: { generate: () => randomBytes(32).toString("hex") },
    cover: coverSvg,
    hasher: { sha256Hex: (text) => createHash("sha256").update(text).digest("hex") },
  });
  await uc.start();
  const boot = Math.round(performance.now() - t);
  console.log(
    JSON.stringify({
      run,
      page: PAGE,
      readMs: read,
      readDecoratedMs: readDecorated,
      bootMs: boot,
      heapMb: mb(),
    }),
  );
  uc.close();
  globalThis.gc?.();
}
await db.destroy();
