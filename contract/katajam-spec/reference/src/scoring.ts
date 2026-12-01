// Results computation (docs/spec/domain.md §7, invariants I7 and I8). Pure functions.
export const BAYES_M = 5;
const EPS = 1e-9;

export interface ScoringCriterion {
  key: string;
  weight: number;
}

export interface ScoringRating {
  /** Rater weight u_r: judgeWeight (or judge-type weight, CS2) for judges, 1 for participants. */
  weight: number;
  scores: Record<string, number>;
}

export interface ScoringSubmission {
  id: string;
  teamId: string;
  teamName: string;
  /** Epoch milliseconds of the first version (tie-break). */
  createdAt: number;
  ratings: ScoringRating[];
}

export interface FinalEntry {
  rank: number | null;
  ranked: boolean;
  submissionId: string;
  teamId: string;
  teamName: string;
  ratingsCount: number;
  weightedVotes: number;
  rawScore: number | null;
  score: number | null;
  criteria: Record<string, number>;
}

/** Rounds to 4 decimals, half away from zero (3.14155 -> 3.1416, -2.00005 -> -2.0001). */
export function round4(x: number): number {
  const scaled = Math.abs(x) * 10_000;
  // Correct binary representation error before rounding (e.g. 1.00005 is stored as 1.0000499999…).
  const r = Math.round(Number(scaled.toPrecision(12)));
  return (Math.sign(x) * r) / 10_000 || 0;
}

/** value_r = Σ_c w_c·s_rc / Σ_c w_c over the criteria present in the rating. */
export function ratingValue(criteria: ScoringCriterion[], scores: Record<string, number>): number {
  let num = 0;
  let den = 0;
  for (const c of criteria) {
    const s = scores[c.key];
    if (s === undefined) continue;
    num += c.weight * s;
    den += c.weight;
  }
  return den === 0 ? 0 : num / den;
}

interface Aggregate {
  sub: ScoringSubmission;
  v: number;
  R: number;
  criteria: Record<string, number>;
}

function aggregate(criteria: ScoringCriterion[], sub: ScoringSubmission): Aggregate {
  let v = 0;
  let acc = 0;
  const cNum: Record<string, number> = {};
  const cDen: Record<string, number> = {};
  for (const r of sub.ratings) {
    v += r.weight;
    acc += r.weight * ratingValue(criteria, r.scores);
    for (const c of criteria) {
      const s = r.scores[c.key];
      if (s === undefined) continue;
      cNum[c.key] = (cNum[c.key] ?? 0) + r.weight * s;
      cDen[c.key] = (cDen[c.key] ?? 0) + r.weight;
    }
  }
  const means: Record<string, number> = {};
  for (const c of criteria) if (cDen[c.key]) means[c.key] = cNum[c.key]! / cDen[c.key]!;
  return { sub, v, R: v === 0 ? 0 : acc / v, criteria: means };
}

export function computeResults(
  criteria: ScoringCriterion[],
  minRatings: number,
  submissions: ScoringSubmission[],
  m: number = BAYES_M,
): FinalEntry[] {
  const aggs = submissions.map((s) => aggregate(criteria, s));
  const ranked = aggs.filter((a) => a.sub.ratings.length >= minRatings);
  const unranked = aggs.filter((a) => a.sub.ratings.length < minRatings);
  const C = ranked.length === 0 ? 0 : ranked.reduce((n, a) => n + a.R, 0) / ranked.length;
  const score = (a: Aggregate) => (a.v * a.R + m * C) / (a.v + m);

  const byTie = (a: Aggregate, b: Aggregate) =>
    b.sub.ratings.length - a.sub.ratings.length ||
    a.sub.createdAt - b.sub.createdAt ||
    (a.sub.id < b.sub.id ? -1 : a.sub.id > b.sub.id ? 1 : 0);

  ranked.sort((a, b) => {
    const d = score(b) - score(a);
    return Math.abs(d) >= EPS ? d : byTie(a, b);
  });
  unranked.sort(byTie);

  const roundAll = (o: Record<string, number>) =>
    Object.fromEntries(Object.entries(o).map(([k, x]) => [k, round4(x)]));

  return [
    ...ranked.map((a, i) => ({
      rank: i + 1,
      ranked: true,
      submissionId: a.sub.id,
      teamId: a.sub.teamId,
      teamName: a.sub.teamName,
      ratingsCount: a.sub.ratings.length,
      weightedVotes: a.v,
      rawScore: round4(a.R),
      score: round4(score(a)),
      criteria: roundAll(a.criteria),
    })),
    ...unranked.map((a) => ({
      rank: null,
      ranked: false,
      submissionId: a.sub.id,
      teamId: a.sub.teamId,
      teamName: a.sub.teamName,
      ratingsCount: a.sub.ratings.length,
      weightedVotes: a.v,
      rawScore: a.v === 0 ? null : round4(a.R),
      score: null,
      criteria: roundAll(a.criteria),
    })),
  ];
}
