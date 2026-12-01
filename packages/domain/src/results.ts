// ResultSheet decider (I7, I8): results are computed once, when the jam enters `results`, and
// never recomputed on read.
import {
  streams,
  type Criterion,
  type Emitted,
  type FinalEntry,
  type ResultsEvent,
} from "./events.ts";
import { computeResults, type ScoringRating } from "./scoring.ts";
import { instant } from "./time.ts";

export type ResultSheetState = {
  jamId: string;
  publishedAt: string;
  entries: FinalEntry[];
} | null;

export const initialResultSheet: ResultSheetState = null;

export function evolveResultSheet(_s: ResultSheetState, e: ResultsEvent): ResultSheetState {
  return { jamId: e.data.jamId, publishedAt: e.data.publishedAt, entries: e.data.entries };
}

/** What publishing needs from other streams; the handler reads it from the write side. */
export type JamWorld = {
  /** Submissions of the jam in creation order. */
  submissions: { id: string; teamId: string; version: number; createdAt: string }[];
  ratingsOf: (submissionId: string) => ScoringRating[];
  teamName: (teamId: string) => string;
};

export function publishResults(
  jam: { id: string; slug: string; criteria: Criterion[]; minRatings: number },
  publishedAt: string,
  world: JamWorld,
): Emitted {
  const entries = computeResults(
    jam.criteria,
    jam.minRatings,
    world.submissions.map((s) => ({
      id: s.id,
      teamId: s.teamId,
      teamName: world.teamName(s.teamId),
      createdAt: instant(s.createdAt).epochMilliseconds,
      ratings: world.ratingsOf(s.id),
    })),
  );
  const ranked = entries.filter((e) => e.ranked);
  return {
    streamId: streams.results(jam.id),
    event: {
      type: "ResultsPublished",
      data: {
        jamId: jam.id,
        slug: jam.slug,
        publishedAt,
        rankedCount: ranked.length,
        unrankedCount: entries.length - ranked.length,
        winnerSubmissionId: ranked[0]?.submissionId ?? null,
        entries,
        at: publishedAt,
      },
    },
  };
}
