// Response shapes of the published contract, built from write-side state (command results) or
// from the projections (queries). Same shapes as L13.
import type { BallotState } from "#domain/ballot.ts";
import { themeVisible, type Jam } from "#domain/jam.ts";
import type { Submission } from "#domain/submission.ts";
import { isoSecond } from "#domain/time.ts";

export function jamView(jam: Jam, viewerId: string | null) {
  return {
    id: jam.id,
    slug: jam.slug,
    title: jam.title,
    ownerId: jam.ownerId,
    phase: jam.phase,
    theme: themeVisible(jam, viewerId) ? jam.theme : null,
    timeZone: jam.timeZone,
    maxTeamSize: jam.maxTeamSize,
    aiPolicy: jam.aiPolicy,
    graceMinutes: jam.graceMinutes,
    minRatings: jam.minRatings,
    judgeWeight: jam.judgeWeights.staff,
    judgeWeights: { ...jam.judgeWeights },
    criteria: jam.criteria.map((c) => ({ key: c.key, name: c.name, weight: c.weight })),
    ...(jam.aiUsageCriterion ? { aiUsageCriterion: { ...jam.aiUsageCriterion } } : {}),
    schedule: {
      startsAt: isoSecond(jam.schedule.startsAt),
      submissionDeadline: isoSecond(jam.schedule.submissionDeadline),
      judgingEndsAt: isoSecond(jam.schedule.judgingEndsAt),
    },
    extensions: jam.extensions.map((e) => ({
      extendBy: { ...e.extendBy },
      reason: e.reason,
      at: isoSecond(e.at),
    })),
    createdAt: isoSecond(jam.createdAt),
  };
}
export type JamView = ReturnType<typeof jamView>;

export type TeamView = {
  id: string;
  jamSlug: string;
  name: string;
  captainId: string | null;
  members: { participantId: string; handle: string; joinedAt: string }[];
  createdAt: string;
};

export function submissionView(
  sub: Submission,
  jam: Jam,
  teamName: string,
  cover: (title: string) => string | null,
) {
  return {
    id: sub.id,
    jamSlug: sub.jamSlug,
    teamId: sub.teamId,
    teamName,
    title: sub.title,
    description: sub.description,
    buildUrl: sub.buildUrl,
    sourceUrl: sub.sourceUrl,
    aiDeclaration: {
      used: sub.aiDeclaration.used,
      tools: [...sub.aiDeclaration.tools],
      ...(sub.aiDeclaration.notes !== undefined ? { notes: sub.aiDeclaration.notes } : {}),
    },
    version: sub.version,
    late: sub.late,
    status: jam.phase === "running" ? "open" : "locked",
    coverSvg: cover(sub.title),
    createdAt: isoSecond(sub.createdAt),
    updatedAt: isoSecond(sub.updatedAt),
  };
}
export type SubmissionView = ReturnType<typeof submissionView>;

export function ratingView(
  submissionId: string,
  raterId: string,
  r: NonNullable<BallotState["rating"]>,
) {
  return {
    submissionId,
    raterId,
    raterRole: r.raterRole,
    weight: r.weight,
    scores: { ...r.scores },
    createdAt: isoSecond(r.createdAt),
    updatedAt: isoSecond(r.updatedAt),
  };
}
export type RatingView = ReturnType<typeof ratingView>;
