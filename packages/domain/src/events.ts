// Store events of the KataJam domain (internal model; integration events are translated from these).
// Every payload carries `at`, the domain instant of the fact, so replays never need the wall clock.
// Payloads are type aliases (not interfaces) so they stay assignable to the store's JSON type.

export const PHASES = [
  "draft",
  "registration",
  "running",
  "submissions_closed",
  "judging",
  "results",
  "archived",
] as const;
export type Phase = (typeof PHASES)[number];
export type Role = "organizer" | "participant" | "judge";
export type JudgeType = "staff" | "guest";
export type AiPolicy = "allowed" | "disclosed" | "forbidden";
export type RaterRole = "participant" | "judge";

export const AI_USAGE_KEY = "ai-usage";
export const GUEST_JUDGE_DEFAULT_WEIGHT = 3;

/** One criterion's score as stored in RatingCast v2: a list ordered by key (ADR-0016). */
export type ScoreEntry = { key: string; value: number };
export const toScoreList = (scores: Record<string, number>): ScoreEntry[] =>
  Object.keys(scores)
    .sort()
    .map((key) => ({ key, value: scores[key]! }));
export const fromScoreList = (list: ScoreEntry[]): Record<string, number> =>
  Object.fromEntries(list.map((s) => [s.key, s.value]));
/** Scores as they may sit in the log: v2 list, or the v1 record a fold may still meet (ADR-0016). */
export type Scores = ScoreEntry[] | Record<string, number>;
export const scoreRecord = (s: Scores): Record<string, number> =>
  Array.isArray(s) ? fromScoreList(s) : { ...s };

export type Criterion = { key: string; name: string; weight: number };
export type Schedule = { startsAt: string; submissionDeadline: string; judgingEndsAt: string };
export type ExtendBy = { days?: number; hours?: number; minutes?: number };
export type AiDeclaration = { used: boolean; tools: string[]; notes?: string };
export type AiUsageCriterion = { enabled: boolean; weight: number };

export type FinalEntry = {
  rank: number | null;
  ranked: boolean;
  submissionId: string;
  teamId: string;
  teamName: string;
  ratingsCount: number;
  weightedVotes: number;
  rawScore: number | null;
  score: number | null;
  criteria: Record<string, number>;
};

type Ev<T extends string, D> = { type: T; data: D };

export type ParticipantEvent =
  | Ev<
      "ParticipantRegistered",
      { participantId: string; handle: string; role: Role; judgeType: JudgeType | null; at: string }
    >
  | Ev<"JudgeTypeChanged", { participantId: string; judgeType: JudgeType; at: string }>
  | Ev<"ParticipantDeleted", { participantId: string; pseudonym: string; at: string }>
  | Ev<
      "PersonalDataErased",
      { participantId: string; erasedBy: string; fields: string[]; at: string }
    >;

export type JamScheduledData = {
  jamId: string;
  slug: string;
  title: string;
  ownerId: string;
  theme: string;
  timeZone: string;
  maxTeamSize: number;
  aiPolicy: AiPolicy;
  graceMinutes: number;
  minRatings: number;
  judgeWeight: number;
  judgeWeights: { staff: number; guest: number };
  criteria: Criterion[];
  aiUsageCriterion: AiUsageCriterion | null;
  schedule: Schedule;
  at: string;
};

export type JamEvent =
  | Ev<"JamScheduled", JamScheduledData>
  | Ev<
      "JamPhaseChanged",
      {
        jamId: string;
        slug: string;
        from: Phase;
        to: Phase;
        trigger: "manual" | "schedule";
        at: string;
      }
    >
  | Ev<"ThemeRevealed", { jamId: string; slug: string; theme: string; at: string }>
  | Ev<
      "DeadlineExtended",
      {
        jamId: string;
        slug: string;
        extendBy: ExtendBy;
        reason: string;
        schedule: Schedule;
        at: string;
      }
    >;

export type TeamEvent =
  | Ev<
      "TeamFormed",
      {
        teamId: string;
        jamId: string;
        jamSlug: string;
        name: string;
        captainId: string;
        at: string;
      }
    >
  | Ev<
      "MemberJoined",
      { teamId: string; jamId: string; jamSlug: string; participantId: string; at: string }
    >
  | Ev<
      "MemberLeft",
      { teamId: string; jamId: string; jamSlug: string; participantId: string; at: string }
    >;

export type SubmissionContent = {
  title: string;
  description: string;
  buildUrl: string;
  sourceUrl: string;
  aiDeclaration: AiDeclaration;
};

export type SubmissionChanged = SubmissionContent & {
  submissionId: string;
  jamId: string;
  jamSlug: string;
  teamId: string;
  version: number;
  late: boolean;
  at: string;
};

export type SubmissionEvent =
  | Ev<"SubmissionCreated", SubmissionChanged>
  | Ev<"SubmissionRevised", SubmissionChanged>
  | Ev<"SubmissionLocked", { submissionId: string; jamSlug: string; version: number; at: string }>;

export type BallotEvent =
  | Ev<
      "RatingCast",
      {
        submissionId: string;
        jamSlug: string;
        raterId: string;
        raterRole: RaterRole;
        weight: number;
        scores: Scores;
        replaced: boolean;
        at: string;
      }
    >
  | Ev<
      "RatingWithdrawn",
      {
        submissionId: string;
        jamSlug: string;
        raterId: string;
        reason: "withdrawn" | "conflict-declared";
        at: string;
      }
    >
  | Ev<
      "ConflictDeclared",
      { conflictId: string; submissionId: string; raterId: string; reason?: string; at: string }
    >;

export type ResultsEvent = Ev<
  "ResultsPublished",
  {
    jamId: string;
    slug: string;
    publishedAt: string;
    rankedCount: number;
    unrankedCount: number;
    winnerSubmissionId: string | null;
    entries: FinalEntry[];
    at: string;
  }
>;

export type WebhookEvent = Ev<
  "WebhookRegistered",
  {
    webhookId: string;
    jamId: string;
    jamSlug: string;
    url: string;
    eventTypes: string[];
    secret: string;
    at: string;
  }
>;

export type DomainEvent =
  | ParticipantEvent
  | JamEvent
  | TeamEvent
  | SubmissionEvent
  | BallotEvent
  | ResultsEvent
  | WebhookEvent;

/** An event decided for one stream; handlers group these into one atomic batch. */
export type Emitted = { streamId: string; event: DomainEvent };

export const streams = {
  participant: (id: string) => `participant-${id}`,
  jam: (id: string) => `jam-${id}`,
  team: (id: string) => `team-${id}`,
  submission: (id: string) => `submission-${id}`,
  ballot: (raterId: string, submissionId: string) => `ballot-${raterId}-${submissionId}`,
  results: (jamId: string) => `results-${jamId}`,
  webhook: (id: string) => `webhook-${id}`,
};

/** Who issues a command, as the handler knows it from the token and the participant stream. */
export type Actor = { id: string; role: Role; judgeType: JudgeType | null };

/** Folds the events emitted for one stream into its state (handlers chain decisions with it). */
export function foldEmitted<S, E extends DomainEvent>(
  state: S,
  emitted: Emitted[],
  streamId: string,
  evolve: (s: S, e: E) => S,
): S {
  return emitted
    .filter((x) => x.streamId === streamId)
    .reduce((s, x) => evolve(s, x.event as E), state);
}
