// E125: the result sheet reads one submission's ballots through a per-submission key list, not a
// scan of every ballot (6.4 s -> 0.23 s for 100 submissions x 4 000 raters, measured 2026-12-21).
import { describe, expect, it } from "vitest";
import type { StoredEvent } from "#eventstore/event-store.ts";
import { WriteIndex } from "#application/write-index.ts";

let pos = 0;
const ballot = (
  type: "RatingCast" | "RatingWithdrawn",
  raterId: string,
  submissionId: string,
  fun = 3,
): StoredEvent => ({
  globalPosition: ++pos,
  streamId: `ballot-${raterId}-${submissionId}`,
  streamVersion: 1,
  type,
  schemaVersion: type === "RatingCast" ? 2 : 1,
  metadata: {},
  recordedAt: "2027-03-04T10:00:00.000Z",
  data:
    type === "RatingCast"
      ? {
          submissionId,
          jamSlug: "j",
          raterId,
          raterRole: "community",
          weight: raterId === "judge" ? 3 : 1,
          scores: [{ key: "fun", value: fun }],
          replaced: false,
          at: "2027-03-04T10:00:00.000Z",
        }
      : { submissionId, jamSlug: "j", raterId, reason: "withdrawn", at: "2027-03-04T10:00:00Z" },
});

describe("write index ratingsOf (E125)", () => {
  it("returns the active ratings of one submission in first-ballot order", () => {
    const ix = new WriteIndex();
    ix.apply([
      ballot("RatingCast", "ann", "s1", 1),
      ballot("RatingCast", "judge", "s1", 5),
      ballot("RatingCast", "ann", "s2", 2),
      ballot("RatingCast", "bob", "s1", 4),
      ballot("RatingWithdrawn", "bob", "s1"),
      ballot("RatingCast", "ann", "s1", 2), // re-vote keeps ann first
      ballot("RatingCast", "bob", "s1", 3), // after a withdrawal, still in its first place
    ]);
    const w = ix.world({ id: "jam" } as never);
    expect(w.ratingsOf("s1")).toEqual([
      { weight: 1, scores: { fun: 2 } },
      { weight: 3, scores: { fun: 5 } },
      { weight: 1, scores: { fun: 3 } },
    ]);
    expect(w.ratingsOf("s2")).toEqual([{ weight: 1, scores: { fun: 2 } }]);
    expect(w.ratingsOf("none")).toEqual([]);
  });
});
