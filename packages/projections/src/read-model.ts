// Read side (SPEC §6, ADR-0012): six projections fold store events in global order into query
// views. They reuse the domain's evolve functions where the view is the aggregate's state, never
// decide, and keep one checkpoint each so a rebuild can be verified projection by projection.
import { evolveBallot, initialBallot, type BallotState } from "#domain/ballot.ts";
import type {
  BallotEvent,
  DomainEvent,
  FinalEntry,
  JamEvent,
  SubmissionEvent,
} from "#domain/events.ts";
import { evolveJam, type Jam } from "#domain/jam.ts";
import { evolveSubmission, type Submission } from "#domain/submission.ts";
import { isoSecond } from "#domain/time.ts";
import type { StoredEvent } from "#eventstore/event-store.ts";

export const PROJECTIONS = [
  "jam_view",
  "team_view",
  "submission_list",
  "leaderboard_live",
  "leaderboard_final",
  "audit_timeline",
] as const;
export type ProjectionName = (typeof PROJECTIONS)[number];

export type TeamMemberView = { participantId: string; handle: string; joinedAt: string };
export type TeamView = {
  id: string;
  jamSlug: string;
  name: string;
  captainId: string | null;
  members: TeamMemberView[];
  createdAt: string;
};
export type LiveEntry = {
  submissionId: string;
  teamId: string;
  teamName: string;
  ratingsCount: number;
};
export type AuditEntry = { position: number; type: string; streamId: string; at: string };
export type FinalSheet = { publishedAt: string; entries: FinalEntry[] };
export type Rating = NonNullable<BallotState["rating"]>;

type TeamRow = {
  id: string;
  jamSlug: string;
  name: string;
  captainId: string | null;
  members: { participantId: string; joinedAt: string }[];
  createdAt: string;
};

export interface ReadModel {
  /** Global position of the last event applied. */
  readonly position: number;
  apply(events: readonly StoredEvent[]): void;
  checkpoints(): Record<ProjectionName, number>;
  jam(slug: string): Jam | undefined;
  /** Newest first. */
  jams(): Jam[];
  team(teamId: string): TeamView | undefined;
  teamsOf(jamSlug: string): TeamView[];
  handle(participantId: string): string | undefined;
  /** Oldest first. */
  submissionsOf(jamSlug: string): Submission[];
  submission(submissionId: string): Submission | undefined;
  leaderboardLive(jamSlug: string): LiveEntry[];
  rating(submissionId: string, raterId: string): Rating | null;
  ratingsOf(submissionId: string): (Rating & { raterId: string })[];
  audit(jamSlug: string): AuditEntry[];
  results(jamSlug: string): FinalSheet | null;
}

const TEAM_TYPES = new Set(["TeamFormed", "MemberJoined", "MemberLeft"]);
const SUBMISSION_TYPES = new Set(["SubmissionCreated", "SubmissionRevised", "SubmissionLocked"]);
const BALLOT_TYPES = new Set(["RatingCast", "RatingWithdrawn", "ConflictDeclared"]);
const JAM_TYPES = new Set(["JamScheduled", "JamPhaseChanged", "ThemeRevealed", "DeadlineExtended"]);

/** Interns strings: equal values share one id, so a column of ids holds no string per row. */
class Interner {
  private readonly ids = new Map<string, number>();
  readonly values: string[] = [];
  id(s: string): number {
    let i = this.ids.get(s);
    if (i === undefined) {
      i = this.values.length;
      this.ids.set(s, i);
      this.values.push(s);
    }
    return i;
  }
}

/**
 * The audit timeline of one jam, one row per event, kept as typed columns (D3 amendment 2): a row
 * object per event made the live heap, and so every full GC, grow with the log.
 */
class AuditColumns {
  length = 0;
  private position = new Float64Array(256);
  private refs = new Uint32Array(256 * 3); // type, streamId, at: ids in the shared interner

  push(position: number, type: number, streamId: number, at: number): void {
    if (this.length === this.position.length) {
      const p = new Float64Array(this.length * 2);
      p.set(this.position);
      this.position = p;
      const r = new Uint32Array(this.length * 6);
      r.set(this.refs);
      this.refs = r;
    }
    const i = this.length++;
    this.position[i] = position;
    this.refs[i * 3] = type;
    this.refs[i * 3 + 1] = streamId;
    this.refs[i * 3 + 2] = at;
  }

  rows(strings: readonly string[]): AuditEntry[] {
    const out: AuditEntry[] = [];
    for (let i = 0; i < this.length; i++)
      out.push({
        position: this.position[i]!,
        type: strings[this.refs[i * 3]!]!,
        streamId: strings[this.refs[i * 3 + 1]!]!,
        at: strings[this.refs[i * 3 + 2]!]!,
      });
    return out;
  }
}

export function createReadModel(): ReadModel {
  let position = 0;
  const checkpoints = Object.fromEntries(PROJECTIONS.map((p) => [p, 0])) as Record<
    ProjectionName,
    number
  >;
  const jams = new Map<string, { jam: Jam; position: number }>(); // by jamId
  const slugs = new Map<string, string>(); // slug -> jamId
  const handles = new Map<string, string>();
  const teams = new Map<string, TeamRow>();
  const submissions = new Map<string, Submission>();
  const ballots = new Map<string, BallotState>(); // `${submissionId}|${raterId}`
  // raters per submission, in first-ballot order: ratingsOf reads one submission's ballots
  // instead of scanning every ballot (a live leaderboard read was O(submissions x ballots), E123)
  const ratersOf = new Map<string, Set<string>>();
  // active ratings per submission, kept as ballots change: a live leaderboard read counts without
  // allocating (ADR-0022 profile)
  const rated = new Map<string, number>();
  const audit = new Map<string, AuditColumns>(); // by slug
  const auditStrings = new Interner();
  const results = new Map<string, FinalSheet>(); // by slug

  const jamOf = (slug: string) => {
    const id = slugs.get(slug);
    return id === undefined ? undefined : jams.get(id)?.jam;
  };

  // The captain is a member from TeamFormed on; the MemberJoined handlers emit for the captain
  // is then a no-op, so the view is the same whichever way the history was written.
  function teamFold(e: DomainEvent): void {
    if (e.type === "TeamFormed") {
      const d = e.data;
      teams.set(d.teamId, {
        id: d.teamId,
        jamSlug: d.jamSlug,
        name: d.name,
        captainId: d.captainId,
        members: [{ participantId: d.captainId, joinedAt: isoSecond(d.at) }],
        createdAt: isoSecond(d.at),
      });
    } else if (e.type === "MemberJoined") {
      const t = teams.get(e.data.teamId);
      if (!t || t.members.some((m) => m.participantId === e.data.participantId)) return;
      t.members.push({ participantId: e.data.participantId, joinedAt: isoSecond(e.data.at) });
      t.captainId ??= e.data.participantId;
    } else if (e.type === "MemberLeft") {
      const t = teams.get(e.data.teamId);
      if (!t) return;
      t.members = t.members.filter((m) => m.participantId !== e.data.participantId);
      if (t.captainId === e.data.participantId) t.captainId = t.members[0]?.participantId ?? null;
    }
  }

  function slugOf(e: DomainEvent): string | undefined {
    const d = e.data as { slug?: string; jamSlug?: string; submissionId?: string };
    return (
      d.slug ?? d.jamSlug ?? (d.submissionId ? submissions.get(d.submissionId)?.jamSlug : undefined)
    );
  }

  function applyOne(s: StoredEvent): void {
    const e = { type: s.type, data: s.data } as DomainEvent;
    if (e.type === "ParticipantRegistered") handles.set(e.data.participantId, e.data.handle);
    else if (e.type === "ParticipantDeleted") handles.set(e.data.participantId, e.data.pseudonym);

    if (JAM_TYPES.has(e.type)) {
      const id = (e.data as { jamId: string }).jamId;
      const prev = jams.get(id);
      const next = evolveJam(prev?.jam ?? null, e as JamEvent);
      if (next) {
        jams.set(id, { jam: next, position: prev?.position ?? s.globalPosition });
        slugs.set(next.slug, id);
      }
    }
    if (TEAM_TYPES.has(e.type)) teamFold(e);
    if (SUBMISSION_TYPES.has(e.type)) {
      const id = (e.data as { submissionId: string }).submissionId;
      const next = evolveSubmission(submissions.get(id) ?? null, e as SubmissionEvent);
      if (next) submissions.set(id, next);
    }
    if (BALLOT_TYPES.has(e.type)) {
      const d = e.data as { submissionId: string; raterId: string };
      const key = `${d.submissionId}|${d.raterId}`;
      const before = ballots.get(key);
      const after = evolveBallot(before ?? initialBallot, e as BallotEvent);
      ballots.set(key, after);
      const delta = Number(Boolean(after?.rating)) - Number(Boolean(before?.rating));
      if (delta !== 0) rated.set(d.submissionId, (rated.get(d.submissionId) ?? 0) + delta);
      const raters = ratersOf.get(d.submissionId) ?? new Set<string>();
      ratersOf.set(d.submissionId, raters.add(d.raterId));
    }
    if (e.type === "ResultsPublished")
      results.set(e.data.slug, { publishedAt: e.data.publishedAt, entries: e.data.entries });

    const slug = slugOf(e);
    if (slug !== undefined) {
      let list = audit.get(slug);
      if (!list) audit.set(slug, (list = new AuditColumns()));
      list.push(
        s.globalPosition,
        auditStrings.id(s.type),
        auditStrings.id(s.streamId),
        auditStrings.id((s.data as { at: string }).at),
      );
    }
  }

  const teamView = (t: TeamRow): TeamView => ({
    id: t.id,
    jamSlug: t.jamSlug,
    name: t.name,
    captainId: t.captainId,
    members: t.members.map((m) => ({
      participantId: m.participantId,
      handle: handles.get(m.participantId) ?? m.participantId,
      joinedAt: m.joinedAt,
    })),
    createdAt: t.createdAt,
  });

  const submissionsOf = (slug: string) =>
    [...submissions.values()].filter((s) => s.jamSlug === slug);

  const ratingsOf = (submissionId: string) =>
    [...(ratersOf.get(submissionId) ?? [])].flatMap((raterId) => {
      const rating = ballots.get(`${submissionId}|${raterId}`)?.rating;
      return rating ? [{ ...rating, raterId }] : [];
    });

  return {
    get position() {
      return position;
    },
    apply(events) {
      for (const s of events) {
        if (s.globalPosition <= position) continue;
        applyOne(s);
        position = s.globalPosition;
        for (const p of PROJECTIONS) checkpoints[p] = position;
      }
    },
    checkpoints: () => ({ ...checkpoints }),
    jam: jamOf,
    jams: () =>
      [...jams.values()]
        .sort((a, b) =>
          a.jam.createdAt === b.jam.createdAt
            ? b.position - a.position
            : a.jam.createdAt < b.jam.createdAt
              ? 1
              : -1,
        )
        .map((x) => x.jam),
    team: (id) => {
      const t = teams.get(id);
      return t && teamView(t);
    },
    teamsOf: (slug) => [...teams.values()].filter((t) => t.jamSlug === slug).map(teamView),
    handle: (id) => handles.get(id),
    submissionsOf,
    submission: (id) => submissions.get(id),
    leaderboardLive: (slug) =>
      submissionsOf(slug)
        .map((s) => ({
          entry: {
            submissionId: s.id,
            teamId: s.teamId,
            teamName: teams.get(s.teamId)?.name ?? "",
            ratingsCount: rated.get(s.id) ?? 0,
          },
          createdAt: s.createdAt,
        }))
        .sort(
          (a, b) =>
            b.entry.ratingsCount - a.entry.ratingsCount ||
            a.createdAt.localeCompare(b.createdAt) ||
            a.entry.submissionId.localeCompare(b.entry.submissionId),
        )
        .map((x) => x.entry),
    rating: (submissionId, raterId) => ballots.get(`${submissionId}|${raterId}`)?.rating ?? null,
    ratingsOf,
    audit: (slug) => audit.get(slug)?.rows(auditStrings.values) ?? [],
    results: (slug) => results.get(slug) ?? null,
  };
}
