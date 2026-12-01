// CLI commands (SPEC §2): operate on the event log through the EventStore port only. A rebuild or a
// replay folds a fresh read model from `readAll`, so it never touches a running server's state.
import { createHash } from "node:crypto";
import type { EventStore, StoredEvent } from "#eventstore/event-store.ts";
import {
  createReadModel,
  PROJECTIONS,
  type ProjectionName,
  type ReadModel,
} from "#projections/read-model.ts";

const PAGE = 1000;

/** Feeds `rm` every event with fromPosition < globalPosition <= to; returns how many it applied. */
async function fold(
  store: EventStore,
  rm: ReadModel,
  to = Number.MAX_SAFE_INTEGER,
): Promise<number> {
  let applied = 0;
  for (;;) {
    const page = (await store.readAll(rm.position, PAGE)).filter((e) => e.globalPosition <= to);
    if (page.length === 0) return applied;
    rm.apply(page);
    applied += page.length;
    if (page.length < PAGE) return applied;
  }
}

export interface InspectResult {
  streamId: string;
  version: number;
  events: {
    version: number;
    position: number;
    type: string;
    schemaVersion: number;
    recordedAt: string;
    data: StoredEvent["data"];
    metadata: StoredEvent["metadata"];
  }[];
}

export async function inspect(store: EventStore, streamId: string): Promise<InspectResult> {
  const events = await store.readStream(streamId);
  if (events.length === 0) throw new Error(`unknown stream ${streamId}`);
  return {
    streamId,
    version: events[events.length - 1]!.streamVersion,
    events: events.map((e) => ({
      version: e.streamVersion,
      position: e.globalPosition,
      type: e.type,
      schemaVersion: e.schemaVersion,
      recordedAt: e.recordedAt,
      data: e.data,
      metadata: e.metadata,
    })),
  };
}

/** The query view a projection serves, in a canonical order, for the rebuild digest. */
function view(rm: ReadModel, projection: ProjectionName): unknown {
  const slugs = rm
    .jams()
    .map((j) => j.slug)
    .sort();
  const perJam = (f: (slug: string) => unknown) => slugs.map((slug) => [slug, f(slug)]);
  switch (projection) {
    case "jam_view":
      return slugs.map((slug) => rm.jam(slug));
    case "team_view":
      return perJam((slug) => rm.teamsOf(slug));
    case "submission_list":
      return perJam((slug) => rm.submissionsOf(slug));
    case "leaderboard_live":
      return perJam((slug) => rm.leaderboardLive(slug));
    case "leaderboard_final":
      return perJam((slug) => rm.results(slug));
    case "audit_timeline":
      return perJam((slug) => rm.audit(slug));
  }
}

/** SHA-256 of a projection's view; equal digests mean equal query results. */
export function digestOf(rm: ReadModel, projection: ProjectionName): string {
  return createHash("sha256")
    .update(JSON.stringify(view(rm, projection)))
    .digest("hex");
}

export interface RebuildResult {
  projection: ProjectionName;
  events: number;
  position: number;
  checkpoint: number;
  digest: string;
  ms: number;
}

export async function rebuild(store: EventStore, projection: string): Promise<RebuildResult> {
  if (!(PROJECTIONS as readonly string[]).includes(projection))
    throw new Error(`unknown projection ${projection} (one of ${PROJECTIONS.join(", ")})`);
  const name = projection as ProjectionName;
  const started = performance.now();
  const rm = createReadModel();
  const events = await fold(store, rm);
  const ms = Math.round(performance.now() - started);
  const digest = digestOf(rm, name);
  return {
    projection: name,
    events,
    position: rm.position,
    checkpoint: rm.checkpoints()[name],
    digest,
    ms,
  };
}

export interface ReplayResult {
  position: number;
  jams: { slug: string; phase: string; teams: number; submissions: number }[];
}

export async function replay(store: EventStore, to: number): Promise<ReplayResult> {
  if (!Number.isInteger(to) || to < 0)
    throw new Error(`position must be a non-negative integer, got ${to}`);
  const rm = createReadModel();
  await fold(store, rm, to);
  return {
    position: rm.position,
    jams: rm
      .jams()
      .map((j) => ({
        slug: j.slug,
        phase: j.phase,
        teams: rm.teamsOf(j.slug).length,
        submissions: rm.submissionsOf(j.slug).length,
      }))
      .sort((a, b) => a.slug.localeCompare(b.slug)),
  };
}

/** Copies the whole log into an empty store, one event at a time, keeping positions and instants. */
export async function copyLog(from: EventStore, to: EventStore): Promise<number> {
  if ((await to.headPosition()) !== 0) throw new Error("target store is not empty");
  let copied = 0;
  let cursor = 0;
  for (;;) {
    const page = await from.readAll(cursor, PAGE);
    for (const e of page) {
      await to.append(
        e.streamId,
        e.streamVersion - 1,
        [{ type: e.type, schemaVersion: e.schemaVersion, data: e.data, metadata: e.metadata }],
        { recordedAt: e.recordedAt },
      );
      cursor = e.globalPosition;
      copied++;
    }
    if (page.length < PAGE) return copied;
  }
}
