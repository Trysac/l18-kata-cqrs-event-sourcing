// Given/when/then helpers shared by the decider tests.
import { expect } from "vitest";
import { DomainError } from "#domain/errors.ts";
import type { Actor, Emitted, Phase } from "#domain/events.ts";
import { createJam, evolveJam, type CreateJamInput, type Jam } from "#domain/jam.ts";
import type { JamWorld } from "#domain/results.ts";
import type { ScoringRating } from "#domain/scoring.ts";

export const at = (s: string) => Temporal.Instant.from(s);
export const NOW = at("2027-02-20T09:00:00.123Z");

export const organizer: Actor = { id: "usr_org", role: "organizer", judgeType: null };
export const otherOrganizer: Actor = { id: "usr_org2", role: "organizer", judgeType: null };
export const ann: Actor = { id: "usr_ann", role: "participant", judgeType: null };
export const bob: Actor = { id: "usr_bob", role: "participant", judgeType: null };
export const cid: Actor = { id: "usr_cid", role: "participant", judgeType: null };
export const staff: Actor = { id: "usr_stf", role: "judge", judgeType: "staff" };
export const guest: Actor = { id: "usr_gst", role: "judge", judgeType: "guest" };

export const SCHEDULE = {
  startsAt: "2027-03-01T10:00:00Z",
  submissionDeadline: "2027-03-03T10:00:00Z",
  judgingEndsAt: "2027-03-05T10:00:00Z",
};

export const jamInput = (over: Partial<CreateJamInput> = {}): CreateJamInput => ({
  slug: "spring-jam",
  title: "Spring Jam",
  theme: "Echoes",
  timeZone: "Europe/Madrid",
  criteria: [
    { key: "fun", name: "Fun", weight: 2 },
    { key: "art", name: "Art", weight: 1 },
  ],
  schedule: SCHEDULE,
  ...over,
});

/** Given a scheduled jam (optionally forced into a phase). */
export function givenJam(phase: Phase = "draft", over: Partial<CreateJamInput> = {}): Jam {
  const [e] = createJam(
    { jamId: "jam_1", actor: organizer, body: jamInput(over), now: NOW },
    false,
  );
  const jam = evolveJam(null, e!.event as never)!;
  return { ...jam, phase };
}

export const world = (
  submissions: JamWorld["submissions"] = [],
  ratings: Record<string, ScoringRating[]> = {},
): JamWorld => ({
  submissions,
  ratingsOf: (id) => ratings[id] ?? [],
  teamName: (id) => `Team ${id}`,
});

export const types = (emitted: Emitted[]) => emitted.map((x) => x.event.type);
export const data = (x: Emitted | undefined) => x!.event.data as Record<string, unknown>;

/** Then the command is rejected with `code` (and the exact detail or pointer when given). */
export function expectRejected(
  fn: () => unknown,
  code: string,
  detail?: string,
  pointer?: string,
): void {
  let caught: unknown;
  try {
    fn();
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(DomainError);
  const err = caught as DomainError;
  expect(err.code).toBe(code);
  if (detail !== undefined) expect(err.message).toBe(detail);
  if (pointer !== undefined) expect(err.pointer).toBe(pointer);
}
