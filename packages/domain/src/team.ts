// Team decider: formation and membership (I3), plus the CS5 leave on erasure.
import { forbidden, notFound, rejected } from "./errors.ts";
import { streams, type Actor, type Emitted, type Role, type TeamEvent } from "./events.ts";
import type { Jam } from "./jam.ts";
import { isoFull } from "./time.ts";

export type TeamState = {
  id: string;
  jamId: string;
  jamSlug: string;
  name: string;
  captainId: string | null;
  members: { participantId: string; joinedAt: string }[];
  /** Everyone who was ever a member: self-rating stays forbidden after leaving (I6). */
  everMembers: string[];
  createdAt: string;
} | null;

export type Team = NonNullable<TeamState>;

export const initialTeam: TeamState = null;

export function evolveTeam(s: TeamState, e: TeamEvent): TeamState {
  switch (e.type) {
    case "TeamFormed":
      return {
        id: e.data.teamId,
        jamId: e.data.jamId,
        jamSlug: e.data.jamSlug,
        name: e.data.name,
        captainId: null,
        members: [],
        everMembers: [],
        createdAt: e.data.at,
      };
    case "MemberJoined": {
      if (!s) return s;
      const id = e.data.participantId;
      return {
        ...s,
        members: [...s.members, { participantId: id, joinedAt: e.data.at }],
        everMembers: s.everMembers.includes(id) ? s.everMembers : [...s.everMembers, id],
        captainId: s.captainId ?? id,
      };
    }
    case "MemberLeft": {
      if (!s) return s;
      const members = s.members.filter((m) => m.participantId !== e.data.participantId);
      const captainId =
        s.captainId === e.data.participantId ? (members[0]?.participantId ?? null) : s.captainId;
      return { ...s, members, captainId };
    }
  }
}

export const isMember = (team: Team, participantId: string) =>
  team.members.some((m) => m.participantId === participantId);

function assertTeamsOpen(jam: Jam): void {
  if (jam.phase !== "registration" && jam.phase !== "running") {
    throw rejected("team-registration-closed", `jam is ${jam.phase}`);
  }
}

const alreadyInTeam = () =>
  rejected("already-in-team", "the participant already belongs to a team in this jam");

const joined = (
  team: { id: string; jamId: string; jamSlug: string },
  participantId: string,
  at: string,
): Emitted => ({
  streamId: streams.team(team.id),
  event: {
    type: "MemberJoined",
    data: { teamId: team.id, jamId: team.jamId, jamSlug: team.jamSlug, participantId, at },
  },
});

export type CreateTeam = { actor: Actor; teamId: string; name: string; now: Temporal.Instant };

/**
 * `actorTeamId` is the actor's current team in this jam and `nameTaken` the case-insensitive
 * name check, both from the write-side index.
 */
export function createTeam(
  cmd: CreateTeam,
  jam: Jam,
  facts: { actorTeamId: string | null; nameTaken: boolean },
): Emitted[] {
  if (cmd.actor.role !== "participant") throw forbidden("only participants form teams");
  assertTeamsOpen(jam);
  if (facts.actorTeamId) throw alreadyInTeam();
  if (facts.nameTaken) throw rejected("team-name-taken", `team name ${cmd.name} is taken`);
  const at = isoFull(cmd.now);
  const team = { id: cmd.teamId, jamId: jam.id, jamSlug: jam.slug };
  return [
    {
      streamId: streams.team(cmd.teamId),
      event: {
        type: "TeamFormed",
        data: {
          teamId: cmd.teamId,
          jamId: jam.id,
          jamSlug: jam.slug,
          name: cmd.name,
          captainId: cmd.actor.id,
          at,
        },
      },
    },
    joined(team, cmd.actor.id, at),
  ];
}

export type AddMember = { actor: Actor; participantId: string; now: Temporal.Instant };

/** `target` is the active (not deleted) participant or null; `targetTeamId` its team in the jam. */
export function addMember(
  cmd: AddMember,
  team: TeamState,
  jam: Jam,
  facts: { target: { id: string; role: Role } | null; targetTeamId: string | null },
): Emitted[] {
  if (!team) throw notFound("team");
  if (cmd.actor.id !== cmd.participantId && cmd.actor.id !== team.captainId) {
    throw forbidden("only the participant or the captain may add a member");
  }
  if (!facts.target) throw notFound("participant");
  if (facts.target.role !== "participant") throw forbidden("only participants can be team members");
  assertTeamsOpen(jam);
  if (facts.targetTeamId) throw alreadyInTeam();
  if (team.members.length >= jam.maxTeamSize) {
    throw rejected("team-full", `the team has ${jam.maxTeamSize} members`);
  }
  return [joined(team, cmd.participantId, isoFull(cmd.now))];
}

export type RemoveMember = { actor: Actor; participantId: string; now: Temporal.Instant };

export function removeMember(cmd: RemoveMember, team: TeamState, jam: Jam): Emitted[] {
  if (!team) throw notFound("team");
  if (cmd.actor.id !== cmd.participantId && cmd.actor.id !== team.captainId) {
    throw forbidden("only the member or the captain may remove a member");
  }
  if (!isMember(team, cmd.participantId)) throw notFound("member");
  assertTeamsOpen(jam);
  return [leaveTeam(team, cmd.participantId, cmd.now)];
}

/** CS5: the member leaves without checks (teams of open jams only; the handler picks them). */
export function leaveTeam(team: Team, participantId: string, now: Temporal.Instant): Emitted {
  return {
    streamId: streams.team(team.id),
    event: {
      type: "MemberLeft",
      data: {
        teamId: team.id,
        jamId: team.jamId,
        jamSlug: team.jamSlug,
        participantId,
        at: isoFull(now),
      },
    },
  };
}
