// Published language (spec asyncapi/, ADR-0010): store events are translated into CloudEvents 1.0
// with only the fields of the public schema. Internal events (participant registration, judge
// type, conflicts, webhooks) are never published.
import { scoreRecord, type Schedule, type Scores } from "#domain/events.ts";
import { isoSecond } from "#domain/time.ts";
import type { StoredEvent } from "#eventstore/event-store.ts";

type D = Record<string, unknown>;
type Mapping = { context: string; subject: (d: D) => string; data: (d: D) => D };

const schedule = (s: Schedule) => ({
  startsAt: isoSecond(s.startsAt),
  submissionDeadline: isoSecond(s.submissionDeadline),
  judgingEndsAt: isoSecond(s.judgingEndsAt),
});
const pick =
  (...keys: string[]) =>
  (d: D): D =>
    Object.fromEntries(keys.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
const by = (key: string) => (d: D) => d[key] as string;

const MAPPINGS: Record<string, Mapping> = {
  JamScheduled: {
    context: "jams",
    subject: by("jamId"),
    data: (d) => ({
      ...pick("jamId", "slug", "title", "timeZone")(d),
      schedule: schedule(d.schedule as Schedule),
    }),
  },
  JamPhaseChanged: {
    context: "jams",
    subject: by("jamId"),
    data: pick("jamId", "slug", "from", "to", "trigger"),
  },
  ThemeRevealed: { context: "jams", subject: by("jamId"), data: pick("jamId", "slug", "theme") },
  DeadlineExtended: {
    context: "jams",
    subject: by("jamId"),
    data: (d) => ({
      ...pick("jamId", "slug", "extendBy", "reason")(d),
      schedule: schedule(d.schedule as Schedule),
    }),
  },
  TeamFormed: {
    context: "teams",
    subject: by("teamId"),
    data: pick("teamId", "jamSlug", "name", "captainId"),
  },
  MemberJoined: {
    context: "teams",
    subject: by("teamId"),
    data: pick("teamId", "jamSlug", "participantId"),
  },
  MemberLeft: {
    context: "teams",
    subject: by("teamId"),
    data: pick("teamId", "jamSlug", "participantId"),
  },
  ParticipantDeleted: {
    context: "teams",
    subject: by("participantId"),
    data: pick("participantId", "pseudonym"),
  },
  SubmissionCreated: {
    context: "submissions",
    subject: by("submissionId"),
    data: pick("submissionId", "teamId", "jamSlug", "version", "late"),
  },
  SubmissionRevised: {
    context: "submissions",
    subject: by("submissionId"),
    data: pick("submissionId", "teamId", "jamSlug", "version", "late"),
  },
  SubmissionLocked: {
    context: "submissions",
    subject: by("submissionId"),
    data: pick("submissionId", "jamSlug", "version"),
  },
  RatingCast: {
    context: "evaluation",
    subject: by("submissionId"),
    // the public schema keeps scores as a record; the store's v2 list is internal (ADR-0016)
    data: (d) => ({
      ...pick("submissionId", "jamSlug", "raterId", "raterRole", "weight")(d),
      scores: scoreRecord(d.scores as Scores),
      replaced: d.replaced,
    }),
  },
  RatingWithdrawn: {
    context: "evaluation",
    subject: by("submissionId"),
    data: pick("submissionId", "jamSlug", "raterId", "reason"),
  },
  ResultsPublished: {
    context: "results",
    subject: by("jamId"),
    data: pick(
      "jamId",
      "slug",
      "publishedAt",
      "rankedCount",
      "unrankedCount",
      "winnerSubmissionId",
    ),
  },
};

export function isPublished(type: string): boolean {
  return type in MAPPINGS;
}

/** The CloudEvent for a stored event, or null when the event is internal. */
export function toIntegration(e: StoredEvent, id: string): Record<string, unknown> | null {
  const m = MAPPINGS[e.type];
  if (!m) return null;
  const d = e.data as D;
  const traceparent = (e.metadata as { traceparent?: unknown }).traceparent;
  return {
    specversion: "1.0",
    id,
    source: `/katajam/${m.context}`,
    type: `dev.katajam.${m.context}.${e.type}.v1`,
    subject: m.subject(d),
    time: isoSecond(d.at as string),
    datacontenttype: "application/json",
    ...(typeof traceparent === "string" ? { traceparent } : {}),
    data: m.data(d),
  };
}
