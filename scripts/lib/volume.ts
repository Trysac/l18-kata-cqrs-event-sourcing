// Synthetic volume for SPEC §11: replicate the seed log into independent copies, and measure what a
// snapshot saves when one long stream is loaded. Used by scripts/volume.ts and test/volume.
import { isDeepStrictEqual } from "node:util";
import { sql, type Kysely } from "kysely";
import type { Db } from "#adapters/pg/pg-event-store.ts";
import type { EventStore, Json, StoredEvent } from "#eventstore/event-store.ts";
import type { TeamEvent } from "#domain/events.ts";
import { evolveTeam, initialTeam, type TeamState } from "#domain/team.ts";

const ID = /\b(usr|team|jam|sub)_[0-9a-f]{12}\b/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g;
const hex4 = (k: number) => k.toString(16).padStart(4, "0");

/**
 * Returns `copies` copies of `base`, renumbered 1..n in log order, each copy with its own ids
 * (`usr_|team_|jam_|sub_` and UUIDs get the copy number in their first 4 hex digits) and jam
 * slugs (`<slug>-c<k>`). Stream versions are kept; encryption key ids (`pk_…`) are not touched.
 */
export function replicate(base: StoredEvent[], copies: number): StoredEvent[] {
  const slugs = new Set<string>();
  for (const e of base) {
    const slug = (e.data as { slug?: unknown; jamSlug?: unknown }).slug;
    if (e.type === "JamScheduled" && typeof slug === "string") slugs.add(slug);
  }
  const slugRe = slugs.size
    ? new RegExp(
        `"(${[...slugs].map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})"`,
        "g",
      )
    : null;
  const out: StoredEvent[] = [];
  for (let k = 1; k <= copies; k++) {
    const h = hex4(k);
    const rewrite = (s: string) => {
      let r = s.replace(ID, (m, p: string) => `${p}_${h}${m.slice(p.length + 5)}`);
      r = r.replace(UUID, (m) => h + m.slice(4));
      if (slugRe) r = r.replace(slugRe, (_m, s: string) => `"${s}-c${k}"`);
      return r;
    };
    for (const e of base) {
      out.push({
        ...e,
        globalPosition: out.length + 1,
        streamId: rewrite(JSON.stringify(e.streamId)).slice(1, -1),
        data: JSON.parse(rewrite(JSON.stringify(e.data))) as Json,
        metadata: JSON.parse(rewrite(JSON.stringify(e.metadata))) as Json,
      });
    }
  }
  return out;
}

export interface SnapshotEffect {
  streamEvents: number;
  every: number;
  /** Stream version covered by the last snapshot taken. */
  snapshotVersion: number;
  tailEvents: number;
  fullFoldMs: number;
  snapshotFoldMs: number;
  equal: boolean;
}

const asTeamEvent = (e: StoredEvent) => ({ type: e.type, data: e.data }) as unknown as TeamEvent;
const fold = (s: TeamState, es: StoredEvent[]) => es.map(asTeamEvent).reduce(evolveTeam, s);

/**
 * Appends one team stream of `length` events (TeamFormed, then members joining and leaving),
 * saves a snapshot every `every` events, and loads the stream twice: full fold from version 1,
 * and snapshot + tail. ADR-0005 describes this policy; the handlers do not use it yet.
 */
export async function snapshotEffect(
  store: EventStore,
  length: number,
  every = 100,
): Promise<SnapshotEffect> {
  const streamId = "team-team_5a0000000000";
  const at = "2027-01-01T00:00:00Z";
  const base = { teamId: "team_5a0000000000", jamId: "jam_5a0000000000", jamSlug: "volume", at };
  let state: TeamState = initialTeam;
  let snapshotVersion = 0;
  for (let v = 1; v <= length; v++) {
    const participantId = `usr_${(v - (v % 2)).toString(16).padStart(12, "0")}`;
    const event =
      v === 1
        ? { type: "TeamFormed", data: { ...base, name: "Volume", captainId: "usr_000000000000" } }
        : { type: v % 2 === 0 ? "MemberJoined" : "MemberLeft", data: { ...base, participantId } };
    const [stored] = await store.append(streamId, v - 1, [
      event as unknown as { type: string; data: Json },
    ]);
    state = fold(state, [stored!]);
    if (v % every === 0) {
      await store.saveSnapshot({
        streamId,
        streamVersion: v,
        snapshotVersion: 1,
        state: state as unknown as Json,
      });
      snapshotVersion = v;
    }
  }

  let t = performance.now();
  const full = fold(initialTeam, await store.readStream(streamId));
  const fullFoldMs = performance.now() - t;

  t = performance.now();
  const snap = await store.loadSnapshot(streamId);
  const tail = await store.readStream(streamId, (snap?.streamVersion ?? 0) + 1);
  const fromSnapshot = fold((snap?.state ?? initialTeam) as unknown as TeamState, tail);
  const snapshotFoldMs = performance.now() - t;

  return {
    streamEvents: length,
    every,
    snapshotVersion,
    tailEvents: tail.length,
    fullFoldMs,
    snapshotFoldMs,
    // structural, not JSON.stringify: a jsonb snapshot comes back with its keys reordered (E122)
    equal: isDeepStrictEqual(full, fromSnapshot),
  };
}

/**
 * Docker phase D4: writes a replicated log into an empty PostgreSQL `events` table (owner role),
 * keeping its global positions, in multi-row batches through `unnest`, then moves the sequence on.
 */
export async function bulkLoadPostgres(
  db: Kysely<Db>,
  events: readonly StoredEvent[],
  batchSize = 5000,
): Promise<{ ms: number; batches: number }> {
  const t = performance.now();
  let batches = 0;
  for (let i = 0; i < events.length; i += batchSize) {
    const b = events.slice(i, i + batchSize);
    await sql`insert into events (global_position, stream_id, stream_version, type, schema_version, data, metadata, recorded_at)
      select * from unnest(
        ${b.map((e) => e.globalPosition)}::bigint[], ${b.map((e) => e.streamId)}::text[],
        ${b.map((e) => e.streamVersion)}::int[], ${b.map((e) => e.type)}::text[],
        ${b.map((e) => e.schemaVersion)}::int[], ${b.map((e) => JSON.stringify(e.data))}::jsonb[],
        ${b.map((e) => JSON.stringify(e.metadata))}::jsonb[], ${b.map((e) => e.recordedAt)}::text[])`.execute(
      db,
    );
    batches++;
  }
  await sql`select setval('events_global_position_seq', ${events.length})`.execute(db);
  await sql.raw("analyze events").execute(db);
  return { ms: Math.round(performance.now() - t), batches };
}
