// Ballot decider: one stream per (rater, submission) holding the rating and the conflict (I6).
import { forbidden, notFound, rejected } from "./errors.ts";
import {
  AI_USAGE_KEY,
  scoreRecord,
  PHASES,
  streams,
  type Actor,
  type BallotEvent,
  type Emitted,
  type RaterRole,
} from "./events.ts";
import type { Jam } from "./jam.ts";
import type { SubmissionState } from "./submission.ts";
import type { TeamState } from "./team.ts";
import { isoFull, isoSecond } from "./time.ts";

export type BallotState = {
  rating: {
    raterRole: RaterRole;
    weight: number;
    scores: Record<string, number>;
    createdAt: string;
    updatedAt: string;
  } | null;
  conflict: { id: string; reason?: string; createdAt: string } | null;
};

export const initialBallot: BallotState = { rating: null, conflict: null };

export function evolveBallot(s: BallotState, e: BallotEvent): BallotState {
  switch (e.type) {
    case "RatingCast": {
      const at = isoSecond(e.data.at);
      return {
        ...s,
        rating: {
          raterRole: e.data.raterRole,
          weight: e.data.weight,
          scores: scoreRecord(e.data.scores),
          createdAt: s.rating?.createdAt ?? at,
          updatedAt: at,
        },
      };
    }
    case "RatingWithdrawn":
      return { ...s, rating: null };
    case "ConflictDeclared":
      return {
        ...s,
        conflict: {
          id: e.data.conflictId,
          ...(e.data.reason ? { reason: e.data.reason } : {}),
          createdAt: isoSecond(e.data.at),
        },
      };
  }
}

function assertCanRate(actor: Actor, jam: Jam): void {
  if (actor.role === "organizer") throw forbidden("organizers do not rate");
  if (jam.phase !== "judging") throw rejected("rating-closed", `jam is ${jam.phase}`);
}

/** I6: participants weigh 1; judges weigh the jam's staff or guest weight. */
export const raterWeight = (jam: Jam, actor: Actor): number =>
  actor.role === "participant"
    ? 1
    : actor.judgeType === "guest"
      ? jam.judgeWeights.guest
      : jam.judgeWeights.staff;

export type CastRating = { actor: Actor; scores: Record<string, number>; now: Temporal.Instant };

export function castRating(
  cmd: CastRating,
  sub: SubmissionState,
  team: TeamState,
  jam: Jam,
  ballot: BallotState,
): { created: boolean; events: Emitted[] } {
  if (!sub) throw notFound("submission");
  assertCanRate(cmd.actor, jam);
  if (team?.everMembers.includes(cmd.actor.id)) {
    throw rejected("self-rating-forbidden", "members may not rate their own submission");
  }
  if (ballot.conflict) {
    throw rejected("conflict-of-interest", "the rater declared a conflict with this submission");
  }
  const expected = jam.criteria
    .map((c) => c.key)
    .filter((k) => k !== AI_USAGE_KEY || sub.aiDeclaration.used)
    .sort();
  const got = Object.keys(cmd.scores).sort();
  if (expected.join(",") !== got.join(",")) {
    throw rejected("criteria-mismatch", `expected scores for: ${expected.join(", ")}`);
  }
  return {
    created: ballot.rating === null,
    events: [
      {
        streamId: streams.ballot(cmd.actor.id, sub.id),
        event: {
          type: "RatingCast",
          data: {
            submissionId: sub.id,
            jamSlug: jam.slug,
            raterId: cmd.actor.id,
            raterRole: cmd.actor.role as RaterRole,
            weight: raterWeight(jam, cmd.actor),
            scores: cmd.scores,
            replaced: ballot.rating !== null,
            at: isoFull(cmd.now),
          },
        },
      },
    ],
  };
}

export type WithdrawRating = { actor: Actor; now: Temporal.Instant };

export function withdrawRating(
  cmd: WithdrawRating,
  sub: SubmissionState,
  jam: Jam,
  ballot: BallotState,
): Emitted[] {
  if (!sub) throw notFound("submission");
  assertCanRate(cmd.actor, jam);
  if (!ballot.rating) throw notFound("rating");
  return [withdrawn(cmd.actor.id, sub.id, jam.slug, "withdrawn", cmd.now)];
}

export type DeclareConflict = {
  actor: Actor;
  conflictId: string;
  reason?: string;
  now: Temporal.Instant;
};

/** The organizer check comes before the submission lookup, as in the reference oracle. */
export function declareConflict(
  cmd: DeclareConflict,
  sub: SubmissionState,
  jam: Jam | null,
  ballot: BallotState,
): {
  conflict: {
    id: string;
    submissionId: string;
    raterId: string;
    reason?: string;
    createdAt: string;
  };
  events: Emitted[];
} {
  if (cmd.actor.role === "organizer") throw forbidden("organizers do not rate");
  if (!sub || !jam) throw notFound("submission");
  if (PHASES.indexOf(jam.phase) >= PHASES.indexOf("results")) {
    throw rejected("rating-closed", `jam is ${jam.phase}`);
  }
  if (ballot.conflict) throw rejected("conflict-already-declared", "already declared");
  const at = isoFull(cmd.now);
  const reason = cmd.reason ? { reason: cmd.reason } : {};
  const events: Emitted[] = [
    {
      streamId: streams.ballot(cmd.actor.id, sub.id),
      event: {
        type: "ConflictDeclared",
        data: {
          conflictId: cmd.conflictId,
          submissionId: sub.id,
          raterId: cmd.actor.id,
          ...reason,
          at,
        },
      },
    },
  ];
  if (ballot.rating)
    events.push(withdrawn(cmd.actor.id, sub.id, jam.slug, "conflict-declared", cmd.now));
  return {
    conflict: {
      id: cmd.conflictId,
      submissionId: sub.id,
      raterId: cmd.actor.id,
      ...reason,
      createdAt: isoSecond(cmd.now),
    },
    events,
  };
}

function withdrawn(
  raterId: string,
  submissionId: string,
  jamSlug: string,
  reason: "withdrawn" | "conflict-declared",
  now: Temporal.Instant,
): Emitted {
  return {
    streamId: streams.ballot(raterId, submissionId),
    event: {
      type: "RatingWithdrawn",
      data: { submissionId, jamSlug, raterId, reason, at: isoFull(now) },
    },
  };
}
