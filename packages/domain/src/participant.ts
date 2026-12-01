// Participant decider: demo identities (organizer, participant, judge) and CS5 erasure.
import { forbidden, invalid, notFound, rejected } from "./errors.ts";
import {
  streams,
  type Actor,
  type Emitted,
  type JudgeType,
  type ParticipantEvent,
  type Role,
} from "./events.ts";
import { isoFull } from "./time.ts";

export type ParticipantState = {
  id: string;
  handle: string;
  role: Role;
  judgeType: JudgeType | null;
  deleted: boolean;
} | null;

export const initialParticipant: ParticipantState = null;

export function evolveParticipant(s: ParticipantState, e: ParticipantEvent): ParticipantState {
  switch (e.type) {
    case "ParticipantRegistered":
      return {
        id: e.data.participantId,
        handle: e.data.handle,
        role: e.data.role,
        judgeType: e.data.judgeType,
        deleted: false,
      };
    case "JudgeTypeChanged":
      return s && { ...s, judgeType: e.data.judgeType };
    case "ParticipantDeleted":
      return s && { ...s, handle: e.data.pseudonym, deleted: true };
    case "PersonalDataErased":
      return s;
  }
}

export const asActor = (p: NonNullable<ParticipantState>): Actor => ({
  id: p.id,
  role: p.role,
  judgeType: p.judgeType,
});

export type IssueDemoIdentity = {
  /** Id to use when the handle is new. */
  participantId: string;
  role: Role;
  handle: string;
  judgeType?: JudgeType;
  now: Temporal.Instant;
};

/**
 * Demo token issue: registers the handle or reuses its owner. `holder` is the current owner of
 * the handle (write-side index), or null when the handle is free.
 */
export function issueDemoIdentity(
  cmd: IssueDemoIdentity,
  holder: ParticipantState,
): { participantId: string; events: Emitted[] } {
  if (cmd.handle.startsWith("deleted-")) {
    throw invalid("/handle", "handles starting with deleted- are reserved for pseudonyms");
  }
  if (cmd.judgeType && cmd.role !== "judge") {
    throw invalid("/judgeType", "judgeType applies only to judges");
  }
  const at = isoFull(cmd.now);
  if (holder) {
    if (holder.role !== cmd.role) {
      throw rejected("handle-taken", `handle ${cmd.handle} is used by a ${holder.role}`);
    }
    const events: Emitted[] =
      cmd.judgeType && holder.judgeType !== cmd.judgeType
        ? [
            {
              streamId: streams.participant(holder.id),
              event: {
                type: "JudgeTypeChanged",
                data: { participantId: holder.id, judgeType: cmd.judgeType, at },
              },
            },
          ]
        : [];
    return { participantId: holder.id, events };
  }
  return {
    participantId: cmd.participantId,
    events: [
      {
        streamId: streams.participant(cmd.participantId),
        event: {
          type: "ParticipantRegistered",
          data: {
            participantId: cmd.participantId,
            handle: cmd.handle,
            role: cmd.role,
            judgeType: cmd.role === "judge" ? (cmd.judgeType ?? "staff") : null,
            at,
          },
        },
      },
    ],
  };
}

export type DeleteParticipant = {
  actor: Actor;
  /** `deleted-` + first 8 hex chars of sha256(id); computed by the crypto adapter. */
  pseudonym: string;
  now: Temporal.Instant;
};

/**
 * CS5 / I9: the owner pseudonymizes their own profile. Leaving open teams is decided by the team
 * decider in the same batch (handler), before this event.
 */
export function deleteParticipant(cmd: DeleteParticipant, target: ParticipantState): Emitted[] {
  if (!target || target.deleted) throw notFound("participant");
  if (cmd.actor.id !== target.id) throw forbidden("a profile can only be deleted by its owner");
  if (cmd.actor.role === "organizer") {
    throw forbidden("organizer profiles own jams and cannot be deleted");
  }
  return [
    {
      streamId: streams.participant(target.id),
      event: {
        type: "ParticipantDeleted",
        data: { participantId: target.id, pseudonym: cmd.pseudonym, at: isoFull(cmd.now) },
      },
    },
  ];
}

/**
 * CS5 audit (ADR-0017): who erased whose personal fields, and when. Emitted after
 * `deleteParticipant` in the same batch; the key itself is dropped by the vault adapter.
 */
export function eraseParticipantData(cmd: {
  actor: Actor;
  participantId: string;
  now: Temporal.Instant;
}): Emitted[] {
  return [
    {
      streamId: streams.participant(cmd.participantId),
      event: {
        type: "PersonalDataErased",
        data: {
          participantId: cmd.participantId,
          erasedBy: cmd.actor.id,
          fields: ["handle"],
          at: isoFull(cmd.now),
        },
      },
    },
  ];
}
