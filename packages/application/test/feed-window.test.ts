// D3 amendment 2: the integration feed keeps only the last CloudEvents built; older ones are
// rebuilt from the log on read, with the same seq, id and content.
import { describe, expect, it } from "vitest";
import { MemoryEventStore } from "#eventstore/memory-event-store.ts";
import { createUseCases } from "#application/usecases.ts";
import { TestableClock } from "#shared/time.ts";

const jam = (i: number) => ({
  slug: `jam-${i}`,
  title: `Jam ${i}`,
  theme: "Echoes",
  timeZone: "Europe/Madrid",
  criteria: [{ key: "fun", name: "Fun", weight: 1 }],
  schedule: {
    startsAt: "2027-03-01T10:00:00Z",
    submissionDeadline: "2027-03-03T10:00:00Z",
    judgingEndsAt: "2027-03-05T10:00:00Z",
  },
});

function setup(store: MemoryEventStore, feedWindow?: number) {
  let n = 0;
  return createUseCases({
    store,
    clock: new TestableClock("2027-02-20T09:00:00.250Z"),
    ids: { next: (prefix) => `${prefix}_${String(++n).padStart(4, "0")}` },
    secrets: { generate: () => "s".repeat(64) },
    cover: () => null,
    ...(feedWindow ? { feedWindow } : {}),
  });
}

describe("integration feed window (D3 amendment 2)", () => {
  it("holds at most two windows of CloudEvents and rebuilds older ones from the log", async () => {
    const store = new MemoryEventStore();
    const uc = setup(store, 3);
    await uc.start();
    const olga = await uc.demoUser({}, "organizer", "olga"); // internal: not in the feed
    for (let i = 0; i < 20; i++) await uc.createJam({}, olga, jam(i)); // JamScheduled each

    const stats = uc.feedStats();
    expect(stats.length).toBe(20);
    expect(stats.built).toBeLessThan(2 * 3);

    // a second process on the same log, with every CloudEvent still in its window
    const whole = setup(store);
    await whole.start();
    expect(whole.feedStats().built).toBe(20);
    const all = await whole.events(0);
    expect(all.map((e) => e.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(all[0]!.event).toMatchObject({ id: "evt_000001" });

    expect(await uc.events(0)).toEqual(all);
    expect(await uc.events(7)).toEqual(all.slice(7));
    expect(await uc.events(19)).toEqual(all.slice(19));
    expect(await uc.events(20)).toEqual([]);
    expect(await uc.feedLength()).toBe(20);
  });
});
