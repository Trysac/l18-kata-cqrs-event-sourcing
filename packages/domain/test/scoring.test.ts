import { describe, expect, it } from "vitest";
import type { ResultsEvent } from "#domain/events.ts";
import { evolveResultSheet, initialResultSheet, publishResults } from "#domain/results.ts";
import { computeResults, ratingValue, round4, type ScoringSubmission } from "#domain/scoring.ts";
import { data, world } from "./fixtures.ts";

const CRITERIA = [
  { key: "fun", weight: 2 },
  { key: "art", weight: 1 },
];
const r = (weight: number, fun: number, art: number) => ({ weight, scores: { fun, art } });
const sub = (
  id: string,
  createdAt: number,
  ratings: ScoringSubmission["ratings"],
): ScoringSubmission => ({
  id,
  teamId: `team_${id}`,
  teamName: `Team ${id}`,
  createdAt,
  ratings,
});

describe("round4", () => {
  it("rounds half away from zero, correcting binary error", () => {
    expect(round4(3.14155)).toBe(3.1416);
    expect(round4(-2.00005)).toBe(-2.0001);
    expect(round4(1.00005)).toBe(1.0001);
    expect(round4(-0.00001)).toBe(0);
    expect(Object.is(round4(-0.00001), -0)).toBe(false);
  });
});

describe("ratingValue", () => {
  it("weighs the criteria present in the rating", () => {
    expect(ratingValue(CRITERIA, { fun: 4, art: 1 })).toBe(3);
    expect(ratingValue(CRITERIA, { art: 5 })).toBe(5);
    expect(ratingValue(CRITERIA, {})).toBe(0);
  });
});

describe("computeResults (I7, I8)", () => {
  it("ranks by Bayesian score with m = 5 and the mean of ranked raw scores", () => {
    const out = computeResults(CRITERIA, 1, [
      sub("a", 1, [r(1, 5, 5), r(2, 4, 1)]),
      sub("b", 2, [r(1, 1, 1)]),
    ]);
    // a: v=3, R=(1·5 + 2·3)/3 = 11/3; b: v=1, R=1; C=(11/3+1)/2 = 7/3
    expect(out.map((e) => [e.rank, e.submissionId])).toEqual([
      [1, "a"],
      [2, "b"],
    ]);
    expect(out[0]).toEqual({
      rank: 1,
      ranked: true,
      submissionId: "a",
      teamId: "team_a",
      teamName: "Team a",
      ratingsCount: 2,
      weightedVotes: 3,
      rawScore: 3.6667,
      score: round4((3 * (11 / 3) + 5 * (7 / 3)) / 8),
      criteria: { fun: round4(13 / 3), art: round4(7 / 3) },
    });
  });

  it("lists submissions below minRatings unranked, after the ranked ones", () => {
    const out = computeResults(CRITERIA, 2, [
      sub("x", 1, []),
      sub("a", 5, [r(1, 3, 3), r(1, 3, 3)]),
      sub("y", 2, [r(1, 5, 5)]),
    ]);
    expect(out.map((e) => [e.rank, e.submissionId])).toEqual([
      [1, "a"],
      [null, "y"],
      [null, "x"],
    ]);
    expect(out[2]).toMatchObject({ ranked: false, rawScore: null, score: null, criteria: {} });
    expect(out[1]).toMatchObject({ rawScore: 5, score: null });
  });

  it("breaks ties by ratings count, creation time, then id", () => {
    const same = [r(1, 3, 3)];
    const out = computeResults(CRITERIA, 0, [
      sub("c", 2, same),
      sub("b", 1, same),
      sub("a", 1, same),
      sub("d", 9, [...same, ...same]),
    ]);
    expect(out.map((e) => e.submissionId)).toEqual(["d", "a", "b", "c"]);
  });

  it("returns C = 0 when nothing is ranked", () => {
    expect(computeResults(CRITERIA, 3, [sub("a", 1, [r(1, 1, 1)])])[0]!.ranked).toBe(false);
    expect(computeResults(CRITERIA, 0, [])).toEqual([]);
  });
});

describe("publishResults", () => {
  const jam = {
    id: "jam_1",
    slug: "spring-jam",
    criteria: CRITERIA.map((c) => ({ ...c, name: c.key })),
    minRatings: 1,
  };
  const subs = [
    { id: "s1", teamId: "t1", version: 1, createdAt: "2027-03-02T08:00:00Z" },
    { id: "s2", teamId: "t2", version: 2, createdAt: "2027-03-02T07:00:00Z" },
  ];

  it("publishes the computed entries and the winner", () => {
    const out = publishResults(jam, "2027-03-05T10:00:00Z", world(subs, { s1: [r(1, 5, 5)] }));
    expect(out.streamId).toBe("results-jam_1");
    expect(data(out)).toMatchObject({
      jamId: "jam_1",
      slug: "spring-jam",
      publishedAt: "2027-03-05T10:00:00Z",
      rankedCount: 1,
      unrankedCount: 1,
      winnerSubmissionId: "s1",
      at: "2027-03-05T10:00:00Z",
    });
    const sheet = evolveResultSheet(initialResultSheet, out.event as ResultsEvent)!;
    expect(sheet.entries.map((e) => [e.submissionId, e.teamName])).toEqual([
      ["s1", "Team t1"],
      ["s2", "Team t2"],
    ]);
  });

  it("has no winner without ranked entries", () => {
    expect(
      data(publishResults(jam, "2027-03-05T10:00:00Z", world(subs))).winnerSubmissionId,
    ).toBeNull();
  });
});
