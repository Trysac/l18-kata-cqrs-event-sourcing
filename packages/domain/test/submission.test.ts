import { describe, expect, it } from "vitest";
import { foldEmitted, type Emitted, type SubmissionEvent } from "#domain/events.ts";
import {
  evolveSubmission,
  initialSubmission,
  putSubmission,
  type PutSubmissionInput,
  type SubmissionState,
} from "#domain/submission.ts";
import type { Team } from "#domain/team.ts";
import { NOW, ann, at, bob, data, expectRejected, givenJam } from "./fixtures.ts";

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

const body = (over: Partial<PutSubmissionInput> = {}): PutSubmissionInput => ({
  title: "Echo Run",
  buildUrl: "https://build.example.test/echo",
  sourceUrl: "https://src.example.test/echo",
  aiDeclaration: { used: true, tools: ["copilot"] },
  ...over,
});

const RUNNING_NOW = at("2027-03-02T08:00:00.5Z");
const fold = (s: SubmissionState, out: Emitted[]) =>
  foldEmitted<SubmissionState, SubmissionEvent>(s, out, "submission-sub_1", evolveSubmission);

const put = (
  over: {
    jam?: ReturnType<typeof givenJam>;
    team?: Team | null;
    existing?: SubmissionState;
    b?: PutSubmissionInput;
    actor?: typeof ann;
    now?: Temporal.Instant;
  } = {},
) =>
  putSubmission(
    {
      actor: over.actor ?? ann,
      submissionId: "sub_1",
      body: over.b ?? body(),
      now: over.now ?? RUNNING_NOW,
    },
    over.jam ?? givenJam("running"),
    over.team === undefined ? team : over.team,
    over.existing ?? initialSubmission,
  );

describe("putSubmission (I4, I5)", () => {
  it("creates version 1 with defaults on the first put", () => {
    const { created, events } = put({
      b: body({ aiDeclaration: undefined }),
      jam: givenJam("running", { aiPolicy: "allowed" }),
    });
    expect(created).toBe(true);
    expect(events).toHaveLength(1);
    expect(events[0]!.streamId).toBe("submission-sub_1");
    expect(events[0]!.event.type).toBe("SubmissionCreated");
    expect(data(events[0])).toEqual({
      submissionId: "sub_1",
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
      at: "2027-03-02T08:00:00.5Z",
    });
  });

  it("revises the existing submission keeping its id and creation time", () => {
    const first = fold(initialSubmission, put().events);
    const { created, events } = put({
      existing: first,
      b: body({ description: "v2" }),
      now: at("2027-03-02T09:00:00Z"),
    });
    expect(created).toBe(false);
    expect(events[0]!.event.type).toBe("SubmissionRevised");
    expect(data(events[0])).toMatchObject({ submissionId: "sub_1", version: 2, description: "v2" });
    const s = fold(first, events)!;
    expect(s.version).toBe(2);
    expect(s.createdAt).toBe("2027-03-02T08:00:00.5Z");
    expect(s.updatedAt).toBe("2027-03-02T09:00:00Z");
    expect(s.locked).toBe(false);
  });

  it("uses the existing submission's id, not the proposed one", () => {
    const existing = { ...fold(initialSubmission, put().events)!, id: "sub_old" };
    expect(put({ existing }).events[0]!.streamId).toBe("submission-sub_old");
  });

  it("marks a put after the deadline but within grace as late", () => {
    expect(data(put({ now: at("2027-03-03T10:00:00Z") }).events[0]).late).toBe(false);
    expect(data(put({ now: at("2027-03-03T10:00:00.001Z") }).events[0]).late).toBe(true);
  });

  it("rejects an unknown team or a team of another jam", () => {
    expectRejected(() => put({ team: null }), "not-found", "team not found");
    expectRejected(() => put({ team: { ...team, jamId: "jam_2" } }), "not-found", "team not found");
  });

  it("rejects non-members, even former members", () => {
    expectRejected(
      () => put({ actor: bob, jam: givenJam("draft") }),
      "not-team-member",
      "only team members may change the submission",
    );
  });

  it.each(["draft", "registration"] as const)("is not open in %s", (phase) => {
    expectRejected(() => put({ jam: givenJam(phase) }), "submissions-not-open", `jam is ${phase}`);
  });

  it.each(["submissions_closed", "judging", "results", "archived"] as const)(
    "is locked in %s",
    (phase) => {
      expectRejected(
        () => put({ jam: givenJam(phase) }),
        "submission-locked",
        "the deadline and the grace period are over",
      );
    },
  );

  it("requires a declaration when the policy is disclosed", () => {
    expectRejected(
      () => put({ b: body({ aiDeclaration: undefined }) }),
      "ai-declaration-required",
      "this jam requires an AI usage declaration",
    );
  });

  it("rejects declared AI use when the policy forbids it", () => {
    const jam = givenJam("running", { aiPolicy: "forbidden" });
    expectRejected(
      () => put({ jam }),
      "ai-policy-violation",
      "this jam forbids the use of AI tools",
    );
    expectRejected(
      () => put({ jam, b: body({ aiDeclaration: { used: false, tools: ["x"] } }) }),
      "ai-policy-violation",
    );
    expect(put({ jam, b: body({ aiDeclaration: { used: false, tools: [] } }) }).created).toBe(true);
    expect(put({ jam, b: body({ aiDeclaration: undefined }) }).created).toBe(true);
  });
});

describe("evolveSubmission", () => {
  it("locks the submission", () => {
    const s = fold(initialSubmission, put().events);
    const locked = evolveSubmission(s, {
      type: "SubmissionLocked",
      data: { submissionId: "sub_1", jamSlug: "spring-jam", version: 1, at: NOW.toString() },
    });
    expect(locked!.locked).toBe(true);
    expect(
      evolveSubmission(null, {
        type: "SubmissionLocked",
        data: { submissionId: "sub_1", jamSlug: "s", version: 1, at: "x" },
      }),
    ).toBeNull();
  });
});
