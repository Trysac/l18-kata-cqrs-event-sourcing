// SQL EventStore on Kysely: PGlite (PostgreSQL 17 in WASM) locally, PostgreSQL 17 in docker-phase.
// The events table is insert-only: a trigger raises on UPDATE/DELETE (on PostgreSQL the app role
// also lacks those grants, see docs/adr/0001).
import { PGlite } from "@electric-sql/pglite";
import { Kysely, sql } from "kysely";
import {
  checkBatch,
  ConcurrencyError,
  Listeners,
  nowIso,
  type AppendOptions,
  type EventStore,
  type Json,
  type NewEvent,
  type Snapshot,
  type StoredEvent,
  type StreamAppend,
} from "#eventstore/event-store.ts";
import { PGliteDialect } from "#shared/pglite-dialect.ts";

interface EventRow {
  global_position: string | number;
  stream_id: string;
  stream_version: number;
  type: string;
  schema_version: number;
  data: Json;
  metadata: Json;
  recorded_at: string;
}

export interface Db {
  events: {
    global_position: unknown;
    stream_id: string;
    stream_version: number;
    type: string;
    schema_version: number;
    data: unknown;
    metadata: unknown;
    recorded_at: string;
  };
  snapshots: {
    stream_id: string;
    stream_version: number;
    snapshot_version: number;
    state: unknown;
  };
}

export const EVENT_SCHEMA = [
  `create table if not exists events (
     global_position bigserial primary key,
     stream_id text not null,
     stream_version integer not null check (stream_version > 0),
     type text not null,
     schema_version integer not null default 1,
     data jsonb not null,
     metadata jsonb not null default '{}'::jsonb,
     recorded_at text not null,
     unique (stream_id, stream_version))`,
  `create or replace function events_insert_only() returns trigger language plpgsql as $$
   begin raise exception 'events are insert-only'; end $$`,
  `drop trigger if exists events_insert_only on events`,
  `create trigger events_insert_only before update or delete on events
     for each row execute function events_insert_only()`,
  `create table if not exists snapshots (
     stream_id text primary key,
     stream_version integer not null,
     snapshot_version integer not null,
     state jsonb not null)`,
];

const toStored = (r: EventRow): StoredEvent => ({
  globalPosition: Number(r.global_position),
  streamId: r.stream_id,
  streamVersion: r.stream_version,
  type: r.type,
  schemaVersion: r.schema_version,
  data: r.data,
  metadata: r.metadata,
  recordedAt: r.recorded_at,
});

const isUniqueViolation = (e: unknown) =>
  typeof e === "object" && e !== null && (e as { code?: string }).code === "23505";

export class PgEventStore implements EventStore {
  private readonly db: Kysely<Db>;
  private readonly listeners = new Listeners();

  constructor(db: Kysely<Db>) {
    this.db = db;
  }

  static async migrate(db: Kysely<Db>): Promise<void> {
    for (const stmt of EVENT_SCHEMA) await sql.raw(stmt).execute(db);
  }

  async append(
    streamId: string,
    expectedVersion: number,
    events: NewEvent[],
    opts?: AppendOptions,
  ) {
    return this.appendBatch([{ streamId, expectedVersion, events }], opts);
  }

  async appendBatch(batch: StreamAppend[], opts: AppendOptions = {}): Promise<StoredEvent[]> {
    checkBatch(batch);
    const recordedAt = opts.recordedAt ?? nowIso();
    let stored: StoredEvent[];
    try {
      stored =
        batch.length === 1 && batch[0]!.events.length > 0
          ? await this.appendOne(batch[0]!, recordedAt)
          : await this.db.transaction().execute(async (trx) => {
              // check every stream before inserting: a rolled-back insert would burn sequence values
              for (const b of batch) {
                const actual = await versionOf(trx, b.streamId);
                if (actual !== b.expectedVersion) {
                  throw new ConcurrencyError(b.streamId, b.expectedVersion, actual);
                }
              }
              const out: StoredEvent[] = [];
              for (const b of batch) {
                if (b.events.length === 0) continue;
                const rows = await trx
                  .insertInto("events")
                  .values(
                    b.events.map((e, i) => ({
                      stream_id: b.streamId,
                      stream_version: b.expectedVersion + i + 1,
                      type: e.type,
                      schema_version: e.schemaVersion ?? 1,
                      data: JSON.stringify(e.data),
                      metadata: JSON.stringify(e.metadata ?? {}),
                      recorded_at: recordedAt,
                    })),
                  )
                  .returningAll()
                  .execute();
                out.push(...(rows as unknown as EventRow[]).map(toStored));
              }
              return out;
            });
    } catch (e) {
      if (isUniqueViolation(e)) {
        // a concurrent writer won between our version check and the insert
        const b = batch[0]!;
        throw new ConcurrencyError(
          b.streamId,
          b.expectedVersion,
          await this.streamVersion(b.streamId),
        );
      }
      throw e;
    }
    stored.sort((a, b) => a.globalPosition - b.globalPosition);
    this.listeners.emit(stored);
    return stored;
  }

  /**
   * One stream in one statement (ADR-0022): the version check and the insert are a single atomic
   * INSERT ... SELECT, so a command costs one round-trip instead of BEGIN, check, insert, COMMIT.
   * A stale expected version inserts nothing and burns no sequence value; a concurrent writer that
   * wins in between still hits the (stream_id, stream_version) unique key.
   */
  private async appendOne(b: StreamAppend, recordedAt: string): Promise<StoredEvent[]> {
    const { rows } = await sql<EventRow>`
      with cur as (
        select coalesce(max(stream_version), 0) as v from events where stream_id = ${b.streamId})
      insert into events
        (stream_id, stream_version, type, schema_version, data, metadata, recorded_at)
      select ${b.streamId}, cur.v + e.ord, e.type, e.schema_version, e.data::jsonb,
             e.metadata::jsonb, ${recordedAt}
        from cur,
             unnest(${b.events.map((e) => e.type)}::text[],
                    ${b.events.map((e) => e.schemaVersion ?? 1)}::int[],
                    ${b.events.map((e) => JSON.stringify(e.data))}::text[],
                    ${b.events.map((e) => JSON.stringify(e.metadata ?? {}))}::text[])
               with ordinality as e(type, schema_version, data, metadata, ord)
       where cur.v = ${b.expectedVersion}
       order by e.ord
      returning *`.execute(this.db);
    if (rows.length === 0) {
      throw new ConcurrencyError(
        b.streamId,
        b.expectedVersion,
        await this.streamVersion(b.streamId),
      );
    }
    return rows.map(toStored);
  }

  async readStream(streamId: string, fromVersion = 1): Promise<StoredEvent[]> {
    const rows = await this.db
      .selectFrom("events")
      .selectAll()
      .where("stream_id", "=", streamId)
      .where("stream_version", ">=", fromVersion)
      .orderBy("stream_version")
      .execute();
    return (rows as unknown as EventRow[]).map(toStored);
  }

  async readAll(fromPosition = 0, limit?: number): Promise<StoredEvent[]> {
    let q = this.db
      .selectFrom("events")
      .selectAll()
      .where("global_position", ">", fromPosition)
      .orderBy("global_position");
    if (limit !== undefined) q = q.limit(limit);
    return ((await q.execute()) as unknown as EventRow[]).map(toStored);
  }

  async streamVersion(streamId: string): Promise<number> {
    return versionOf(this.db, streamId);
  }

  async headPosition(): Promise<number> {
    const r = await this.db
      .selectFrom("events")
      .select(sql<string>`coalesce(max(global_position), 0)`.as("head"))
      .executeTakeFirstOrThrow();
    return Number(r.head);
  }

  async saveSnapshot(s: Snapshot): Promise<void> {
    const row = {
      stream_id: s.streamId,
      stream_version: s.streamVersion,
      snapshot_version: s.snapshotVersion,
      state: JSON.stringify(s.state),
    };
    await this.db
      .insertInto("snapshots")
      .values(row)
      .onConflict((oc) => oc.column("stream_id").doUpdateSet(row))
      .execute();
  }

  async loadSnapshot(streamId: string): Promise<Snapshot | null> {
    const r = await this.db
      .selectFrom("snapshots")
      .selectAll()
      .where("stream_id", "=", streamId)
      .executeTakeFirst();
    if (!r) return null;
    return {
      streamId: r.stream_id,
      streamVersion: r.stream_version,
      snapshotVersion: r.snapshot_version,
      state: r.state as Json,
    };
  }

  async deleteSnapshots(): Promise<void> {
    await this.db.deleteFrom("snapshots").execute();
  }

  subscribe(listener: (events: StoredEvent[]) => void): () => void {
    return this.listeners.add(listener);
  }
}

async function versionOf(db: Kysely<Db>, streamId: string): Promise<number> {
  const r = await db
    .selectFrom("events")
    .select(sql<number>`coalesce(max(stream_version), 0)`.as("v"))
    .where("stream_id", "=", streamId)
    .executeTakeFirstOrThrow();
  return Number(r.v);
}

/** In-process PGlite database with the event schema applied. */
export async function openPgliteEventStore(pg: PGlite = new PGlite()) {
  const db = new Kysely<Db>({ dialect: new PGliteDialect(pg) });
  await PgEventStore.migrate(db);
  return {
    store: new PgEventStore(db),
    db,
    raw: (statement: string) => sql.raw(statement).execute(db),
    close: () => db.destroy(),
  };
}
