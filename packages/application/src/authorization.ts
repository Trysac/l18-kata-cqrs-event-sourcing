// Permission table evaluated in the application layer (role gate, as in L13). Ownership and phase
// rules live in the deciders.
import { DomainError } from "#domain/errors.ts";
import type { Actor, Role } from "#domain/events.ts";

export type Action =
  | "jam.create"
  | "jam.transition"
  | "jam.extend"
  | "team.form"
  | "team.join"
  | "team.leave"
  | "submission.put"
  | "rating.cast"
  | "rating.read"
  | "rating.withdraw"
  | "conflict.declare"
  | "webhook.subscribe"
  | "participant.delete"
  | "stream.read";

export const PERMISSIONS: Readonly<Record<Action, readonly Role[]>> = {
  "jam.create": ["organizer"],
  "jam.transition": ["organizer"],
  "jam.extend": ["organizer"],
  "team.form": ["participant"],
  "team.join": ["participant"],
  "team.leave": ["participant"],
  "submission.put": ["participant"],
  "rating.cast": ["participant", "judge"],
  "rating.read": ["organizer", "participant", "judge"],
  "rating.withdraw": ["participant", "judge"],
  "conflict.declare": ["participant", "judge"],
  "webhook.subscribe": ["organizer"],
  "participant.delete": ["participant", "judge"],
  "stream.read": ["organizer"],
};

export function authorize(actor: Actor, action: Action): void {
  if (!PERMISSIONS[action].includes(actor.role)) {
    throw new DomainError("forbidden", `a ${actor.role} may not ${action.replace(".", " ")}`);
  }
}
