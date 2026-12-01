// Submission decider: one submission per team, revisable while running (I4, I5).
import { notFound, rejected } from "./errors.ts";
import {
  PHASES,
  streams,
  type Actor,
  type AiDeclaration,
  type Emitted,
  type SubmissionContent,
  type SubmissionEvent,
} from "./events.ts";
import type { Jam } from "./jam.ts";
import { isMember, type TeamState } from "./team.ts";
import { after, instant, isoFull } from "./time.ts";

export type SubmissionState =
  | (SubmissionContent & {
      id: string;
      jamId: string;
      jamSlug: string;
      teamId: string;
      version: number;
      late: boolean;
      locked: boolean;
      createdAt: string;
      updatedAt: string;
    })
  | null;

export type Submission = NonNullable<SubmissionState>;

export const initialSubmission: SubmissionState = null;

export function evolveSubmission(s: SubmissionState, e: SubmissionEvent): SubmissionState {
  switch (e.type) {
    case "SubmissionCreated":
    case "SubmissionRevised": {
      const { submissionId, at, ...rest } = e.data;
      return {
        ...rest,
        id: submissionId,
        locked: false,
        createdAt: s?.createdAt ?? at,
        updatedAt: at,
      };
    }
    case "SubmissionLocked":
      return s && { ...s, locked: true };
  }
}

export type PutSubmissionInput = {
  title: string;
  description?: string;
  buildUrl: string;
  sourceUrl: string;
  aiDeclaration?: AiDeclaration;
};

export type PutSubmission = {
  actor: Actor;
  /** Id used when the team has no submission yet. */
  submissionId: string;
  body: PutSubmissionInput;
  now: Temporal.Instant;
};

/** `existing` is the team's submission, if any (write-side index team → submission). */
export function putSubmission(
  cmd: PutSubmission,
  jam: Jam,
  team: TeamState,
  existing: SubmissionState,
): { created: boolean; events: Emitted[] } {
  if (!team || team.jamId !== jam.id) throw notFound("team");
  if (!isMember(team, cmd.actor.id)) {
    throw rejected("not-team-member", "only team members may change the submission");
  }
  const idx = PHASES.indexOf(jam.phase);
  if (idx < PHASES.indexOf("running"))
    throw rejected("submissions-not-open", `jam is ${jam.phase}`);
  if (idx > PHASES.indexOf("running")) {
    throw rejected("submission-locked", "the deadline and the grace period are over");
  }
  const decl = cmd.body.aiDeclaration;
  if (jam.aiPolicy === "disclosed" && !decl) {
    throw rejected("ai-declaration-required", "this jam requires an AI usage declaration");
  }
  if (jam.aiPolicy === "forbidden" && decl && (decl.used || decl.tools.length > 0)) {
    throw rejected("ai-policy-violation", "this jam forbids the use of AI tools");
  }
  const created = existing === null;
  const id = existing?.id ?? cmd.submissionId;
  const data = {
    submissionId: id,
    jamId: jam.id,
    jamSlug: jam.slug,
    teamId: team.id,
    title: cmd.body.title,
    description: cmd.body.description ?? "",
    buildUrl: cmd.body.buildUrl,
    sourceUrl: cmd.body.sourceUrl,
    aiDeclaration: decl ?? { used: false, tools: [] },
    version: (existing?.version ?? 0) + 1,
    late: after(cmd.now, instant(jam.schedule.submissionDeadline)),
    at: isoFull(cmd.now),
  };
  return {
    created,
    events: [
      {
        streamId: streams.submission(id),
        event: { type: created ? "SubmissionCreated" : "SubmissionRevised", data },
      },
    ],
  };
}
