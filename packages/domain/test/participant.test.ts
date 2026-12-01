import { describe, expect, it } from "vitest";
import type { Emitted, ParticipantEvent } from "#domain/events.ts";
import {
  asActor,
  deleteParticipant,
  evolveParticipant,
  initialParticipant,
  issueDemoIdentity,
  type IssueDemoIdentity,
  type ParticipantState,
} from "#domain/participant.ts";
import { NOW, data, expectRejected, organizer, types } from "./fixtures.ts";

const fold = (s: ParticipantState, out: Emitted[]) =>
  out.reduce((p, x) => evolveParticipant(p, x.event as ParticipantEvent), s);
const issue = (over: Partial<IssueDemoIdentity> = {}, holder: ParticipantState = null) =>
  issueDemoIdentity(
    { participantId: "usr_new", role: "participant", handle: "ann", now: NOW, ...over },
    holder,
  );
const judge = fold(
  initialParticipant,
  issue({ participantId: "usr_jo", role: "judge", handle: "jo" }).events,
)!;

describe("issueDemoIdentity", () => {
  it("registers a free handle", () => {
    const { participantId, events } = issue();
    expect(participantId).toBe("usr_new");
    expect(events[0]!.streamId).toBe("participant-usr_new");
    expect(data(events[0])).toEqual({
      participantId: "usr_new",
      handle: "ann",
      role: "participant",
      judgeType: null,
      at: "2027-02-20T09:00:00.123Z",
    });
    expect(asActor(fold(initialParticipant, events)!)).toEqual({
      id: "usr_new",
      role: "participant",
      judgeType: null,
    });
  });

  it("defaults judges to staff", () => {
    expect(judge.judgeType).toBe("staff");
    expect(data(issue({ role: "judge", judgeType: "guest" }).events[0]).judgeType).toBe("guest");
  });

  it("reuses the holder of the handle with the same role", () => {
    expect(issue({ role: "judge", handle: "jo" }, judge)).toEqual({
      participantId: "usr_jo",
      events: [],
    });
    expect(issue({ role: "judge", handle: "jo", judgeType: "staff" }, judge).events).toEqual([]);
  });

  it("changes the judge type of the holder", () => {
    const { events } = issue(
      { participantId: "usr_x", role: "judge", handle: "jo", judgeType: "guest" },
      judge,
    );
    expect(types(events)).toEqual(["JudgeTypeChanged"]);
    expect(events[0]!.streamId).toBe("participant-usr_jo");
    expect(fold(judge, events)!.judgeType).toBe("guest");
  });

  it("rejects reserved handles, misplaced judgeType and a role clash", () => {
    expectRejected(
      () => issue({ handle: "deleted-abc", judgeType: "guest" }),
      "validation-failed",
      undefined,
      "/handle",
    );
    expectRejected(
      () => issue({ judgeType: "guest" }),
      "validation-failed",
      "judgeType applies only to judges",
      "/judgeType",
    );
    expectRejected(() => issue({}, judge), "handle-taken", "handle ann is used by a judge");
  });
});

describe("deleteParticipant (CS5, I9)", () => {
  const owner = fold(initialParticipant, issue().events)!;
  const del = (target: ParticipantState, actor = asActor(owner)) =>
    deleteParticipant({ actor, pseudonym: "deleted-0123abcd", now: NOW }, target);

  it("pseudonymizes the owner's profile", () => {
    const out = del(owner);
    expect(data(out[0])).toEqual({
      participantId: "usr_new",
      pseudonym: "deleted-0123abcd",
      at: "2027-02-20T09:00:00.123Z",
    });
    expect(fold(owner, out)).toMatchObject({ handle: "deleted-0123abcd", deleted: true });
  });

  it("rejects unknown or deleted targets, other actors and organizers", () => {
    expectRejected(() => del(null), "not-found", "participant not found");
    expectRejected(() => del({ ...owner, deleted: true }), "not-found");
    expectRejected(
      () => del(owner, asActor(judge)),
      "forbidden",
      "a profile can only be deleted by its owner",
    );
    const org = { ...owner, id: "usr_org", role: "organizer" as const };
    expectRejected(
      () => del(org, organizer),
      "forbidden",
      "organizer profiles own jams and cannot be deleted",
    );
  });

  it("ignores changes to a missing participant", () => {
    expect(
      evolveParticipant(null, {
        type: "JudgeTypeChanged",
        data: { participantId: "x", judgeType: "guest", at: "x" },
      }),
    ).toBeNull();
    expect(
      evolveParticipant(null, {
        type: "ParticipantDeleted",
        data: { participantId: "x", pseudonym: "p", at: "x" },
      }),
    ).toBeNull();
  });
});
