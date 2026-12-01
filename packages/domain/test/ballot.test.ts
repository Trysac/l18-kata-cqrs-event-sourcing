import { describe, expect, it } from "vitest";
import {
  castRating,
  declareConflict,
  evolveBallot,
  initialBallot,
  raterWeight,
  withdrawRating,
  type BallotState,
} from "#domain/ballot.ts";
import type { BallotEvent, Emitted } from "#domain/events.ts";
import type { SubmissionState } from "#domain/submission.ts";
import type { Team } from "#domain/team.ts";
import {
  NOW,
  ann,
  at,
  bob,
  cid,
  data,
  expectRejected,
  givenJam,
  guest,
  organizer,
  staff,
  types,
} from "./fixtures.ts";

const sub: NonNullable<SubmissionState> = {
  id: "sub_1",
  jamId: "jam_1",
  jamSlug: "spring-jam",
  teamId: "team_1",
  title: "Echo Run",
  description: "",
  buildUrl: "https://build.example.test/echo",
  sourceUrl: "https://src.example.test/echo",
  aiDeclaration: { used: false, tools: [] },
  version: 1,
  late: false,
  locked: true,
  createdAt: "2027-03-02T08:00:00Z",
  updatedAt: "2027-03-02T08:00:00Z",
};

const team: Team = {
  id: "team_1",
  jamId: "jam_1",
  jamSlug: "spring-jam",
  name: "Rockets",
  captainId: "usr_ann",
  members: [{ participantId: "usr_ann", joinedAt: "2027-02-20T00:00:00Z" }],
  everMembers: ["usr_ann", "usr_bob"],
  createdAt: "2027-02-20T00:00:00Z",
};

const SCORES = { fun: 4, art: 3 };
const judging = givenJam("judging");
const fold = (s: BallotState, out: Emitted[]) =>
  out.reduce((b, x) => evolveBallot(b, x.event as BallotEvent), s);
const cast = (
  actor = cid,
  ballot = initialBallot,
  scores: Record<string, number> = SCORES,
  jam = judging,
  s: SubmissionState = sub,
) => castRating({ actor, scores, now: NOW }, s, team, jam, ballot);

describe("raterWeight (I6)", () => {
  it("weighs participants 1 and judges by type", () => {
    const jam = givenJam("judging", { judgeWeights: { staff: 2, guest: 5 } });
    expect(raterWeight(jam, cid)).toBe(1);
    expect(raterWeight(jam, staff)).toBe(2);
    expect(raterWeight(jam, guest)).toBe(5);
  });
});

describe("castRating", () => {
  it("casts a first rating", () => {
    const { created, events } = cast(staff);
    expect(created).toBe(true);
    expect(events[0]!.streamId).toBe("ballot-usr_stf-sub_1");
    expect(data(events[0])).toEqual({
      submissionId: "sub_1",
      jamSlug: "spring-jam",
      raterId: "usr_stf",
      raterRole: "judge",
      weight: 2,
      scores: SCORES,
      replaced: false,
      at: "2027-02-20T09:00:00.123Z",
    });
  });

  it("replaces an existing rating keeping its creation time", () => {
    const first = fold(initialBallot, cast().events);
    const { created, events } = castRating(
      { actor: cid, scores: { fun: 1, art: 1 }, now: at("2027-03-04T00:00:00.9Z") },
      sub,
      team,
      judging,
      first,
    );
    expect(created).toBe(false);
    expect(data(events[0]).replaced).toBe(true);
    const b = fold(first, events);
    expect(b.rating).toMatchObject({
      scores: { fun: 1, art: 1 },
      createdAt: "2027-02-20T09:00:00Z",
      updatedAt: "2027-03-04T00:00:00Z",
    });
  });

  it("checks submission, organizer, phase, self-rating, conflict and criteria in that order", () => {
    expectRejected(
      () => cast(organizer, initialBallot, {}, givenJam("draft"), null),
      "not-found",
      "submission not found",
    );
    expectRejected(
      () => cast(organizer, initialBallot, {}, givenJam("draft")),
      "forbidden",
      "organizers do not rate",
    );
    expectRejected(
      () => cast(ann, initialBallot, {}, givenJam("results")),
      "rating-closed",
      "jam is results",
    );
    expectRejected(
      () => cast(ann, { rating: null, conflict: { id: "c", createdAt: "x" } }, {}),
      "self-rating-forbidden",
    );
    expectRejected(
      () => cast(bob),
      "self-rating-forbidden",
      "members may not rate their own submission",
    );
    expectRejected(
      () => cast(cid, { rating: null, conflict: { id: "c", createdAt: "x" } }, {}),
      "conflict-of-interest",
    );
    expectRejected(
      () => cast(cid, initialBallot, { fun: 4 }),
      "criteria-mismatch",
      "expected scores for: art, fun",
    );
    expectRejected(() => cast(cid, initialBallot, { fun: 4, art: 3, x: 1 }), "criteria-mismatch");
  });

  it("requires the ai-usage score only when the submission declared AI use", () => {
    const jam = givenJam("judging", { aiUsageCriterion: { enabled: true, weight: 1 } });
    expect(cast(cid, initialBallot, SCORES, jam).created).toBe(true);
    const used = { ...sub, aiDeclaration: { used: true, tools: ["x"] } };
    expectRejected(
      () => cast(cid, initialBallot, SCORES, jam, used),
      "criteria-mismatch",
      "expected scores for: ai-usage, art, fun",
    );
    expect(cast(cid, initialBallot, { ...SCORES, "ai-usage": 2 }, jam, used).created).toBe(true);
  });
});

describe("withdrawRating", () => {
  const withdraw = (ballot: BallotState, s: SubmissionState = sub, jam = judging, actor = cid) =>
    withdrawRating({ actor, now: NOW }, s, jam, ballot);

  it("withdraws the rater's rating", () => {
    const rated = fold(initialBallot, cast().events);
    const out = withdraw(rated);
    expect(data(out[0])).toEqual({
      submissionId: "sub_1",
      jamSlug: "spring-jam",
      raterId: "usr_cid",
      reason: "withdrawn",
      at: "2027-02-20T09:00:00.123Z",
    });
    expect(fold(rated, out).rating).toBeNull();
  });

  it("rejects a missing submission, a closed phase or a missing rating", () => {
    expectRejected(() => withdraw(initialBallot, null), "not-found", "submission not found");
    expectRejected(() => withdraw(initialBallot, sub, givenJam("results")), "rating-closed");
    expectRejected(() => withdraw(initialBallot), "not-found", "rating not found");
  });
});

describe("declareConflict", () => {
  const declare = (
    ballot: BallotState,
    actor = cid,
    jam: ReturnType<typeof givenJam> | null = judging,
    s: SubmissionState = sub,
    reason?: string,
  ) =>
    declareConflict(
      { actor, conflictId: "cfl_1", now: NOW, ...(reason ? { reason } : {}) },
      s,
      jam,
      ballot,
    );

  it("declares a conflict without a rating", () => {
    const { conflict, events } = declare(initialBallot, cid, givenJam("running"), sub, "friend");
    expect(types(events)).toEqual(["ConflictDeclared"]);
    expect(conflict).toEqual({
      id: "cfl_1",
      submissionId: "sub_1",
      raterId: "usr_cid",
      reason: "friend",
      createdAt: "2027-02-20T09:00:00Z",
    });
    expect(fold(initialBallot, events).conflict).toEqual({
      id: "cfl_1",
      reason: "friend",
      createdAt: "2027-02-20T09:00:00Z",
    });
  });

  it("withdraws an existing rating", () => {
    const rated = fold(initialBallot, cast().events);
    const { conflict, events } = declare(rated);
    expect(conflict).not.toHaveProperty("reason");
    expect(types(events)).toEqual(["ConflictDeclared", "RatingWithdrawn"]);
    expect(data(events[1]).reason).toBe("conflict-declared");
    const b = fold(rated, events);
    expect(b.rating).toBeNull();
    expect(b.conflict).toEqual({ id: "cfl_1", createdAt: "2027-02-20T09:00:00Z" });
  });

  it("checks organizer, submission, phase and duplicates in that order", () => {
    expectRejected(
      () => declare(initialBallot, organizer, null, null),
      "forbidden",
      "organizers do not rate",
    );
    expectRejected(() => declare(initialBallot, cid, null), "not-found", "submission not found");
    expectRejected(
      () => declare(initialBallot, cid, judging, null),
      "not-found",
      "submission not found",
    );
    expectRejected(
      () => declare(initialBallot, cid, givenJam("results")),
      "rating-closed",
      "jam is results",
    );
    expectRejected(() => declare(initialBallot, cid, givenJam("archived")), "rating-closed");
    expectRejected(
      () => declare({ rating: null, conflict: { id: "c", createdAt: "x" } }),
      "conflict-already-declared",
      "already declared",
    );
  });
});
