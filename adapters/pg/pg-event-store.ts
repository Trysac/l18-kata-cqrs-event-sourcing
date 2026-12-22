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
  type AppendOutcome,
  type EventStore,
  type IndependentAppend,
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

/**
 * The append of a batch that a unique violation belongs to (review C2): the first stream whose
 * version moved past what the batch expected; if none did (the winner rolled back meanwhile), the
 * stream named in PostgreSQL's `Key (stream_id, stream_version)=(id, n)` detail; else the first.
 */
export function conflictOf(
  batch: readonly StreamAppend[],
  versions: readonly number[],
  detail?: string,
): [StreamAppend, number] {
  const moved = batch.findIndex((b, i) => versions[i] !== b.expectedVersion);
  if (moved >= 0) return [batch[moved]!, versions[moved]!];
  const named = /\(stream_id, stream_version\)=\((.+), \d+\)/.exec(detail ?? "")?.[1];
  const i = Math.max(
    0,
    batch.findIndex((b) => b.streamId === named),
  );
  return [batch[i]!, versions[i]!];
}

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
        // a concurrent writer won between our version check and the insert (review C2: name the
        // stream that lost, not the first of the batch)
        const versions = await Promise.all(batch.map((b) => this.streamVersion(b.streamId)));
        const [b, actual] = conflictOf(batch, versions, (e as { detail?: string }).detail);
        throw new ConcurrencyError(b.streamId, b.expectedVersion, actual);
      }
      throw e;
    }
    stored.sort((a, b) => a.globalPosition - b.globalPosition);
    this.listeners.emit(stored);
    return stored;
  }

  /**
   * Group commit (ADR-0023): every append of the group in one INSERT ... SELECT that reads each
   * stream's version and inserts only the appends whose expected version still holds, so the
   * group commits once and its positions are numbered in array order. A stale append inserts
   * nothing and burns no sequence value. If a writer outside this process wins a race in between
   * (unique key), the group falls back to one append at a time, each with its own outcome.
   */
  async appendEach(appends: IndependentAppend[]): Promise<AppendOutcome[]> {
    checkBatch(appends);
    if (appends.length === 0) return [];
    const rows = appends.flatMap((a, item) =>
      a.events.map((e, i) => ({ a, item, e, ord: i + 1, at: a.recordedAt ?? nowIso() })),
    );
    let inserted: StoredEvent[];
    try {
      const r = await sql<EventRow>`
        with input as (
          select * from unnest(${rows.map((r) => r.a.streamId)}::text[],
                               ${rows.map((r) => r.a.expectedVersion)}::int[],
                               ${rows.map((r) => r.item)}::int[],
                               ${rows.map((r) => r.e.type)}::text[],
                               ${rows.map((r) => r.e.schemaVersion ?? 1)}::int[],
                               ${rows.map((r) => JSON.stringify(r.e.data))}::text[],
                               ${rows.map((r) => JSON.stringify(r.e.metadata ?? {}))}::text[],
                               ${rows.map((r) => r.at)}::text[],
                               ${rows.map((r) => r.ord)}::int[])
            as i(stream_id, expected, item, type, schema_version, data, metadata, recorded_at, ord)),
        cur as (
          select s.stream_id,
                 coalesce((select max(e.stream_version) from events e
                            where e.stream_id = s.stream_id), 0) as v
            from (select distinct stream_id from input) s)
        insert into events
          (stream_id, stream_version, type, schema_version, data, metadata, recorded_at)
        select i.stream_id, cur.v + i.ord, i.type, i.schema_version, i.data::jsonb,
               i.metadata::jsonb, i.recorded_at
          from input i join cur on cur.stream_id = i.stream_id
         where cur.v = i.expected
         order by i.item, i.ord
        returning *`.execute(this.db);
      inserted = r.rows.map(toStored);
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      return this.appendOneByOne(appends);
    }
    inserted.sort((a, b) => a.globalPosition - b.globalPosition);
    const byStream = new Map<string, StoredEvent[]>();
    for (const s of inserted) byStream.set(s.streamId, [...(byStream.get(s.streamId) ?? []), s]);
    // an append without rows was stale, or had no events; one query settles those
    const unsettled = appends.filter((a) => !byStream.has(a.streamId)).map((a) => a.streamId);
    const versions = new Map<string, number>();
    if (unsettled.length > 0) {
      const v = await this.db
        .selectFrom("events")
        .select(["stream_id", sql<number>`max(stream_version)`.as("v")])
        .where("stream_id", "in", unsettled)
        .groupBy("stream_id")
        .execute();
      for (const r of v) versions.set(r.stream_id, Number(r.v));
    }
    this.listeners.emit(inserted);
    return appends.map((a) => {
      const stored = byStream.get(a.streamId);
      if (stored) return stored;
      const actual = versions.get(a.streamId) ?? 0;
      return a.events.length === 0 && actual === a.expectedVersion
        ? []
        : new ConcurrencyError(a.streamId, a.expectedVersion, actual);
    });
  }

  private async appendOneByOne(appends: IndependentAppend[]): Promise<AppendOutcome[]> {
    const out: AppendOutcome[] = [];
    for (const a of appends) {
      try {
        out.push(await this.appendBatch([a], a.recordedAt ? { recordedAt: a.recordedAt } : {}));
      } catch (e) {
        if (!(e instanceof ConcurrencyError)) throw e;
        out.push(e);
      }
    }
    return out;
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
