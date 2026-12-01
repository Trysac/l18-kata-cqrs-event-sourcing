// Property tests (fast-check): invariants that must hold for any input, not just examples.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { TeamEvent } from "#domain/events.ts";
import { computeResults, type ScoringSubmission } from "#domain/scoring.ts";
import { evolveTeam, initialTeam, type TeamState } from "#domain/team.ts";

const CRITERIA = [
  { key: "fun", weight: 2 },
  { key: "art", weight: 1 },
];

const rating = fc.record({
  weight: fc.integer({ min: 1, max: 5 }),
  scores: fc.record({ fun: fc.integer({ min: 1, max: 5 }), art: fc.integer({ min: 1, max: 5 }) }),
});

const submissions = fc
  .uniqueArray(fc.string({ minLength: 1, maxLength: 4 }), { minLength: 1, maxLength: 6 })
  .chain((ids) =>
    fc.tuple(
      ...ids.map((id) =>
        fc.record({
          id: fc.constant(id),
          teamId: fc.constant(`t_${id}`),
          teamName: fc.constant(`Team ${id}`),
          createdAt: fc.integer({ min: 0, max: 10 }),
          ratings: fc.array(rating, { maxLength: 6 }),
        }),
      ),
    ),
  ) as fc.Arbitrary<ScoringSubmission[]>;

describe("computeResults properties", () => {
  it("does not depend on the order of ratings or submissions", () => {
    fc.assert(
      fc.property(
        submissions,
        fc.integer({ min: 0, max: 3 }),
        fc.nat(),
        (subs, minRatings, seed) => {
          const shuffle = <T>(xs: T[]) =>
            [...xs].sort(
              (a, b) => ((xs.indexOf(a) * 7919 + seed) % 13) - ((xs.indexOf(b) * 7919 + seed) % 13),
            );
          const shuffled = shuffle(
            subs.map((s) => ({ ...s, ratings: shuffle(s.ratings).reverse() })),
          );
          expect(computeResults(CRITERIA, minRatings, shuffled)).toEqual(
            computeResults(CRITERIA, minRatings, subs),
          );
        },
      ),
    );
  });

  it("numbers ranked entries 1..n and keeps every submission once", () => {
    fc.assert(
      fc.property(submissions, fc.integer({ min: 0, max: 3 }), (subs, minRatings) => {
        const out = computeResults(CRITERIA, minRatings, subs);
        expect(out.map((e) => e.submissionId).sort()).toEqual(subs.map((s) => s.id).sort());
        const ranked = out.filter((e) => e.ranked);
        expect(ranked.map((e) => e.rank)).toEqual(ranked.map((_, i) => i + 1));
        for (const e of ranked) expect(e.score).toBeGreaterThanOrEqual(0);
        expect(
          out.slice(ranked.length).every((e) => !e.ranked && e.ratingsCount < minRatings),
        ).toBe(true);
      }),
    );
  });
});

const memberEvent = fc.record({
  join: fc.boolean(),
  who: fc.constantFrom("usr_ann", "usr_bob", "usr_cid"),
});

describe("fold properties", () => {
  it("folding from a snapshot equals the full fold", () => {
    fc.assert(
      fc.property(fc.array(memberEvent, { maxLength: 20 }), fc.nat(), (ops, cut) => {
        const events: TeamEvent[] = [
          {
            type: "TeamFormed",
            data: {
              teamId: "t",
              jamId: "j",
              jamSlug: "s",
              name: "N",
              captainId: "usr_ann",
              at: "2027-01-01T00:00:00Z",
            },
          },
          ...ops.map((o): TeamEvent => ({
            type: o.join ? "MemberJoined" : "MemberLeft",
            data: {
              teamId: "t",
              jamId: "j",
              jamSlug: "s",
              participantId: o.who,
              at: "2027-01-02T00:00:00Z",
            },
          })),
        ];
        const fold = (s: TeamState, es: TeamEvent[]) => es.reduce(evolveTeam, s);
        const k = cut % (events.length + 1);
        const snapshot = structuredClone(fold(initialTeam, events.slice(0, k)));
        expect(fold(snapshot, events.slice(k))).toEqual(fold(initialTeam, events));
      }),
    );
  });
});
