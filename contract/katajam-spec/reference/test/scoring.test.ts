import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { computeResults, ratingValue, round4, type ScoringSubmission } from "../src/scoring.ts";

const criteria = [
  { key: "fun", weight: 2 },
  { key: "art", weight: 1 },
];

const r = (weight: number, fun: number, art: number) => ({ weight, scores: { fun, art } });
const sub = (
  id: string,
  createdAt: number,
  ratings: ReturnType<typeof r>[],
): ScoringSubmission => ({
  id,
  teamId: `t-${id}`,
  teamName: `Team ${id}`,
  createdAt,
  ratings,
});

describe("round4", () => {
  it.each([
    [3.14155, 3.1416],
    [1.00005, 1.0001],
    [-2.00005, -2.0001],
    [4115 / 972, 4.2335],
    [4691 / 1188, 3.9487],
    [2, 2],
    [0, 0],
  ])("rounds %d half away from zero to %d", (x, expected) => {
    expect(round4(x)).toBe(expected);
  });
});

describe("ratingValue", () => {
  it("is the criteria-weighted mean of the present scores", () => {
    expect(ratingValue(criteria, { fun: 5, art: 4 })).toBeCloseTo(14 / 3, 12);
    expect(ratingValue(criteria, { fun: 5 })).toBe(5);
    expect(ratingValue(criteria, {})).toBe(0);
  });
});

describe("computeResults — worked example KJ-43 (docs/spec/worked-example.md)", () => {
  const subs = [
    sub("A", 1, [r(2, 5, 4), r(1, 4, 4), r(1, 5, 5)]),
    sub("B", 2, [r(2, 4, 3), r(2, 4, 5), r(1, 3, 3), r(1, 5, 4)]),
    sub("C", 3, [r(1, 5, 5), r(1, 4, 3)]),
    sub("D", 4, [r(2, 3, 3), r(1, 4, 2), r(1, 4, 4)]),
  ];
  const entries = computeResults(criteria, 3, subs);

  it("ranks A, B, D and leaves C unranked", () => {
    expect(entries.map((e) => [e.submissionId, e.rank])).toEqual([
      ["A", 1],
      ["B", 2],
      ["D", 3],
      ["C", null],
    ]);
  });

  it("matches the exact fractions", () => {
    expect(entries[0]).toMatchObject({
      weightedVotes: 4,
      rawScore: 4.5833,
      score: 4.2335,
      criteria: { fun: 4.75, art: 4.25 },
    });
    expect(entries[1]).toMatchObject({
      weightedVotes: 6,
      rawScore: 3.9444,
      score: 3.9487,
      criteria: { fun: 4, art: 3.8333 },
    });
    expect(entries[2]).toMatchObject({ rawScore: 3.3333, score: 3.678 });
    expect(entries[3]).toMatchObject({
      ranked: false,
      score: null,
      rawScore: 4.3333,
      ratingsCount: 2,
    });
  });

  it("with m = 0 the score is the raw mean (seeded fault no-bayes)", () => {
    const flat = computeResults(criteria, 3, subs, 0);
    expect(flat[0]!.score).toBe(flat[0]!.rawScore);
  });
});

describe("computeResults — tie-breaks (I8)", () => {
  const one = [{ key: "fun", weight: 1 }];
  it("prefers more ratings, then the earlier submission, then the id", () => {
    const entries = computeResults(one, 1, [
      {
        id: "z",
        teamId: "tz",
        teamName: "Z",
        createdAt: 20,
        ratings: [{ weight: 1, scores: { fun: 4 } }],
      },
      {
        id: "x",
        teamId: "tx",
        teamName: "X",
        createdAt: 30,
        ratings: [
          { weight: 1, scores: { fun: 4 } },
          { weight: 1, scores: { fun: 4 } },
        ],
      },
      {
        id: "y",
        teamId: "ty",
        teamName: "Y",
        createdAt: 10,
        ratings: [{ weight: 1, scores: { fun: 4 } }],
      },
      {
        id: "w",
        teamId: "tw",
        teamName: "W",
        createdAt: 10,
        ratings: [{ weight: 1, scores: { fun: 4 } }],
      },
    ]);
    expect(entries.map((e) => e.submissionId)).toEqual(["x", "w", "y", "z"]);
  });

  it("handles a jam without ratings", () => {
    const entries = computeResults(one, 1, [
      { id: "a", teamId: "t", teamName: "A", createdAt: 1, ratings: [] },
    ]);
    expect(entries[0]).toMatchObject({
      ranked: false,
      rank: null,
      score: null,
      rawScore: null,
      weightedVotes: 0,
    });
  });
});

// ------------------------------------------------------------------ properties

const ratingArb = fc.record({
  weight: fc.integer({ min: 1, max: 4 }),
  scores: fc.record({ fun: fc.integer({ min: 1, max: 5 }), art: fc.integer({ min: 1, max: 5 }) }),
});
const subsArb = fc
  .array(fc.array(ratingArb, { maxLength: 8 }), { minLength: 1, maxLength: 12 })
  .map((all) => all.map((ratings, i) => sub(`s${i}`, i, ratings)));

describe("computeResults — properties", () => {
  it("ranks are 1..n without gaps and only ranked entries have a score", () => {
    fc.assert(
      fc.property(subsArb, fc.integer({ min: 1, max: 4 }), (subs, minRatings) => {
        const entries = computeResults(criteria, minRatings, subs);
        const ranked = entries.filter((e) => e.ranked);
        expect(ranked.map((e) => e.rank)).toEqual(ranked.map((_, i) => i + 1));
        for (const e of entries) {
          expect(e.ranked).toBe(e.ratingsCount >= minRatings);
          expect(e.score === null).toBe(!e.ranked);
        }
        expect(entries).toHaveLength(subs.length);
      }),
    );
  });

  it("every score stays within the 1..5 scale and is sorted descending", () => {
    fc.assert(
      fc.property(subsArb, (subs) => {
        const ranked = computeResults(criteria, 1, subs).filter((e) => e.ranked);
        for (const e of ranked) {
          expect(e.score!).toBeGreaterThanOrEqual(1);
          expect(e.score!).toBeLessThanOrEqual(5);
        }
        for (let i = 1; i < ranked.length; i++)
          expect(ranked[i - 1]!.score!).toBeGreaterThanOrEqual(ranked[i]!.score! - 1e-4);
      }),
    );
  });

  it("does not depend on the input order of submissions", () => {
    fc.assert(
      fc.property(subsArb, (subs) => {
        const a = computeResults(criteria, 2, subs);
        const b = computeResults(criteria, 2, [...subs].reverse());
        expect(b).toEqual(a);
      }),
    );
  });

  it("the Bayesian score lies between the raw mean and the jam mean C", () => {
    fc.assert(
      fc.property(subsArb, (subs) => {
        const entries = computeResults(criteria, 1, subs).filter((e) => e.ranked);
        if (entries.length === 0) return;
        const C = entries.reduce((n, e) => n + e.rawScore!, 0) / entries.length;
        for (const e of entries) {
          const lo = Math.min(e.rawScore!, C) - 1e-3;
          const hi = Math.max(e.rawScore!, C) + 1e-3;
          expect(e.score!).toBeGreaterThanOrEqual(lo);
          expect(e.score!).toBeLessThanOrEqual(hi);
        }
      }),
    );
  });
});
