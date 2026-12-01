import { describe, expect, it } from "vitest";
import { foldEmitted, type Emitted, type TeamEvent } from "#domain/events.ts";
import {
  addMember,
  createTeam,
  evolveTeam,
  initialTeam,
  isMember,
  leaveTeam,
  removeMember,
  type Team,
  type TeamState,
} from "#domain/team.ts";
import {
  NOW,
  ann,
  at,
  bob,
  cid,
  data,
  expectRejected,
  givenJam,
  organizer,
  staff,
  types,
} from "./fixtures.ts";

const fold = (s: TeamState, out: Emitted[]) =>
  foldEmitted<TeamState, TeamEvent>(s, out, "team-team_1", evolveTeam);
type FormFacts = Parameters<typeof createTeam>[2];
type AddFacts = Parameters<typeof addMember>[3];
const free: FormFacts = { actorTeamId: null, nameTaken: false };
const form = (jam = givenJam("registration"), actor = ann, facts = free) =>
  createTeam({ actor, teamId: "team_1", name: "Rockets", now: NOW }, jam, facts);

/** Given team_1 formed by ann, plus the listed members. */
function givenTeam(...more: string[]): Team {
  let t = fold(initialTeam, form());
  for (const id of more) {
    t = fold(t, [
      {
        streamId: "team-team_1",
        event: {
          type: "MemberJoined",
          data: {
            teamId: "team_1",
            jamId: "jam_1",
            jamSlug: "spring-jam",
            participantId: id,
            at: "2027-02-21T00:00:00Z",
          },
        },
      },
    ]);
  }
  return t!;
}

const target = (id: string, role: "participant" | "judge" = "participant"): AddFacts => ({
  target: { id, role },
  targetTeamId: null,
});

describe("createTeam (I3)", () => {
  it("forms the team with the actor as captain and first member", () => {
    const out = form();
    expect(types(out)).toEqual(["TeamFormed", "MemberJoined"]);
    expect(out.every((x) => x.streamId === "team-team_1")).toBe(true);
    expect(data(out[0])).toEqual({
      teamId: "team_1",
      jamId: "jam_1",
      jamSlug: "spring-jam",
      name: "Rockets",
      captainId: "usr_ann",
      at: "2027-02-20T09:00:00.123Z",
    });
    expect(data(out[1])).toEqual({
      teamId: "team_1",
      jamId: "jam_1",
      jamSlug: "spring-jam",
      participantId: "usr_ann",
      at: "2027-02-20T09:00:00.123Z",
    });
    const t = fold(initialTeam, out)!;
    expect(t.captainId).toBe("usr_ann");
    expect(t.members).toEqual([{ participantId: "usr_ann", joinedAt: "2027-02-20T09:00:00.123Z" }]);
    expect(t.everMembers).toEqual(["usr_ann"]);
    expect(t.createdAt).toBe("2027-02-20T09:00:00.123Z");
  });

  it("is for participants only, checked before the phase", () => {
    expectRejected(
      () => form(givenJam("draft"), staff),
      "forbidden",
      "only participants form teams",
    );
  });

  it.each(["draft", "submissions_closed", "judging", "results", "archived"] as const)(
    "is closed in %s",
    (phase) => {
      expectRejected(() => form(givenJam(phase)), "team-registration-closed", `jam is ${phase}`);
    },
  );

  it("is open while running", () => {
    expect(form(givenJam("running"))).toHaveLength(2);
  });

  it("rejects an actor already in a team before a taken name", () => {
    expectRejected(
      () => form(undefined, ann, { actorTeamId: "team_9", nameTaken: true }),
      "already-in-team",
      "the participant already belongs to a team in this jam",
    );
    expectRejected(
      () => form(undefined, ann, { actorTeamId: null, nameTaken: true }),
      "team-name-taken",
      "team name Rockets is taken",
    );
  });
});

describe("addMember", () => {
  const add = (
    team: TeamState,
    actor = ann,
    id = "usr_bob",
    facts: AddFacts = target(id),
    jam = givenJam("registration"),
  ) => addMember({ actor, participantId: id, now: NOW }, team, jam, facts);

  it("fails for an unknown team", () => {
    expectRejected(() => add(null), "not-found", "team not found");
  });

  it("lets the captain add a member", () => {
    const out = add(givenTeam());
    expect(out).toEqual([
      {
        streamId: "team-team_1",
        event: {
          type: "MemberJoined",
          data: {
            teamId: "team_1",
            jamId: "jam_1",
            jamSlug: "spring-jam",
            participantId: "usr_bob",
            at: "2027-02-20T09:00:00.123Z",
          },
        },
      },
    ]);
  });

  it("lets a participant add themself", () => {
    expect(add(givenTeam(), bob)).toHaveLength(1);
  });

  it("rejects anyone else before looking up the target", () => {
    expectRejected(
      () => add(givenTeam("usr_bob"), bob, "usr_cid", { target: null, targetTeamId: null }),
      "forbidden",
      "only the participant or the captain may add a member",
    );
  });

  it("checks the target, the phase, the membership and the size in that order", () => {
    const team = givenTeam();
    expectRejected(
      () => add(team, ann, "usr_bob", { target: null, targetTeamId: "x" }, givenJam("judging")),
      "not-found",
      "participant not found",
    );
    expectRejected(
      () => add(team, ann, "usr_stf", target("usr_stf", "judge"), givenJam("judging")),
      "forbidden",
      "only participants can be team members",
    );
    expectRejected(
      () =>
        add(
          team,
          ann,
          "usr_bob",
          { target: { id: "usr_bob", role: "participant" }, targetTeamId: "x" },
          givenJam("judging"),
        ),
      "team-registration-closed",
      "jam is judging",
    );
    expectRejected(
      () =>
        add(
          givenTeam("usr_cid"),
          ann,
          "usr_bob",
          { target: { id: "usr_bob", role: "participant" }, targetTeamId: "x" },
          givenJam("registration", { maxTeamSize: 2 }),
        ),
      "already-in-team",
    );
  });

  it("rejects a full team", () => {
    expectRejected(
      () =>
        add(
          givenTeam("usr_cid"),
          ann,
          "usr_bob",
          target("usr_bob"),
          givenJam("running", { maxTeamSize: 2 }),
        ),
      "team-full",
      "the team has 2 members",
    );
    expect(
      add(givenTeam(), ann, "usr_bob", target("usr_bob"), givenJam("running", { maxTeamSize: 2 })),
    ).toHaveLength(1);
  });
});

describe("removeMember", () => {
  const remove = (team: TeamState, actor = ann, id = "usr_bob", jam = givenJam("registration")) =>
    removeMember({ actor, participantId: id, now: NOW }, team, jam);

  it("fails for an unknown team", () => {
    expectRejected(() => remove(null), "not-found", "team not found");
  });

  it("lets the captain or the member remove, nobody else", () => {
    const team = givenTeam("usr_bob", "usr_cid");
    expect(types(remove(team))).toEqual(["MemberLeft"]);
    expect(types(remove(team, bob))).toEqual(["MemberLeft"]);
    expectRejected(
      () => remove(team, cid),
      "forbidden",
      "only the member or the captain may remove a member",
    );
  });

  it("checks membership before the phase", () => {
    expectRejected(
      () => remove(givenTeam(), ann, "usr_bob", givenJam("results")),
      "not-found",
      "member not found",
    );
    expectRejected(
      () => remove(givenTeam("usr_bob"), ann, "usr_bob", givenJam("results")),
      "team-registration-closed",
      "jam is results",
    );
  });

  it("hands the captaincy to the first remaining member, or nobody", () => {
    let team = givenTeam("usr_bob", "usr_cid");
    team = fold(team, remove(team, ann, "usr_ann"))!;
    expect(team.captainId).toBe("usr_bob");
    expect(team.members.map((m) => m.participantId)).toEqual(["usr_bob", "usr_cid"]);
    expect(team.everMembers).toEqual(["usr_ann", "usr_bob", "usr_cid"]);
    team = fold(team, remove(team, cid, "usr_cid"))!;
    expect(team.captainId).toBe("usr_bob");
    team = fold(team, remove(team, bob, "usr_bob"))!;
    expect(team.captainId).toBeNull();
    expect(isMember(team, "usr_bob")).toBe(false);
  });

  it("makes a member who rejoins captain of an empty team, without duplicating everMembers", () => {
    let team = givenTeam();
    team = fold(team, [leaveTeam(team, "usr_ann", NOW)])!;
    team = fold(
      team,
      addMember(
        { actor: ann, participantId: "usr_ann", now: at("2027-02-22T00:00:00Z") },
        team,
        givenJam("registration"),
        target("usr_ann"),
      ),
    )!;
    expect(team.captainId).toBe("usr_ann");
    expect(team.everMembers).toEqual(["usr_ann"]);
  });
});

describe("leaveTeam (CS5)", () => {
  it("emits MemberLeft without checks", () => {
    expect(leaveTeam(givenTeam(), "usr_ann", NOW)).toEqual({
      streamId: "team-team_1",
      event: {
        type: "MemberLeft",
        data: {
          teamId: "team_1",
          jamId: "jam_1",
          jamSlug: "spring-jam",
          participantId: "usr_ann",
          at: "2027-02-20T09:00:00.123Z",
        },
      },
    });
  });

  it("ignores membership events before the team exists", () => {
    expect(evolveTeam(null, leaveTeam(givenTeam(), "usr_ann", NOW).event as TeamEvent)).toBeNull();
    expect(evolveTeam(null, form()[1]!.event as TeamEvent)).toBeNull();
  });

  it("is used by organizers never: they own no team", () => {
    expectRejected(() => form(undefined, organizer), "forbidden");
  });
});
