// Review C2: a unique violation in a multi-stream batch is attributed to the stream that lost.
import { describe, expect, it } from "vitest";
import { conflictOf } from "#adapters/pg/pg-event-store.ts";

const ev = [{ type: "X", data: {} }];
const batch = [
  { streamId: "jam-1", expectedVersion: 0, events: ev },
  { streamId: "team-7", expectedVersion: 2, events: ev },
  { streamId: "user-3", expectedVersion: 1, events: ev },
];

describe("conflictOf (review C2)", () => {
  it("names the stream whose version moved, not the first of the batch", () => {
    const [b, actual] = conflictOf(batch, [0, 3, 1]);
    expect(b.streamId).toBe("team-7");
    expect(actual).toBe(3);
  });

  it("falls back to the stream PostgreSQL names in the error detail", () => {
    const detail = "Key (stream_id, stream_version)=(user-3, 2) already exists.";
    expect(conflictOf(batch, [0, 2, 1], detail)[0].streamId).toBe("user-3");
  });

  it("falls back to the first stream when nothing else tells", () => {
    expect(conflictOf(batch, [0, 2, 1], "unrelated")[0].streamId).toBe("jam-1");
  });
});
