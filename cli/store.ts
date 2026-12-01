// Where the CLI reads the log from: a persistent PGlite data directory (`--data <dir>`), or the
// KataJam seed loaded into memory through the in-process test-mode server (`--seed`).
import { PGlite } from "@electric-sql/pglite";
import type { EventStore } from "#eventstore/event-store.ts";
import { openPgliteEventStore } from "#adapters/pg/pg-event-store.ts";
import { createServer } from "../apps/server/main.ts";
import { loadSeed } from "../contract/katajam-spec/seed/load-via-api.ts";

export interface CliStore {
  store: EventStore;
  close(): Promise<void>;
}

export interface StoreSource {
  data?: string;
  seed?: boolean;
  /** Port of the in-process server that loads the seed (21800–21899). */
  port?: number;
}

export async function openCliStore(src: StoreSource): Promise<CliStore> {
  if (src.data !== undefined) {
    const pg = await openPgliteEventStore(new PGlite(src.data));
    return { store: pg.store, close: () => pg.close() };
  }
  if (src.seed) {
    const port = src.port ?? 21820;
    const server = await createServer({ testMode: true, store: "memory" });
    await server.listen(port);
    try {
      const r = await loadSeed(`http://127.0.0.1:${port}`, () => undefined);
      if (!r.ok) throw new Error("seed load failed (fingerprint mismatch or rejected command)");
      return { store: server.eventStore(), close: () => server.close() };
    } catch (e) {
      await server.close();
      throw e;
    }
  }
  throw new UsageError("choose a store: --data <dir> or --seed");
}

export class UsageError extends Error {}
