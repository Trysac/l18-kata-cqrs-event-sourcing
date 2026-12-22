// ADR-0022: reads of the write index and queries leave the command lane (ADR-0009) when the index
// already holds the store head and no transition is due; commands stay serialized.
import { describe, expect, it } from "vitest";
import { MemoryEventStore } from "#eventstore/memory-event-store.ts";
import type { AppendOptions, StoredEvent, StreamAppend } from "#eventstore/event-store.ts";
import { createUseCases } from "#application/usecases.ts";
import { TestableClock } from "#shared/time.ts";

const JAM = {
  slug: "spring-jam",
  title: "Spring Jam",
  theme: "Echoes",
  timeZone: "Europe/Madrid",
  criteria: [{ key: "fun", name: "Fun", weight: 1 }],
  schedule: {
    startsAt: "2027-03-01T10:00:00Z",
    submissionDeadline: "2027-03-03T10:00:00Z",
    judgingEndsAt: "2027-03-05T10:00:00Z",
  },
};

/** A memory store whose appends can be held open, like a slow database transaction. */
class GatedStore extends MemoryEventStore {
  gate: Promise<void> | null = null;
  override async appendBatch(batch: StreamAppend[], opts?: AppendOptions): Promise<StoredEvent[]> {
    if (this.gate) await this.gate;
    return super.appendBatch(batch, opts);
  }
}

function setup(store = new GatedStore()) {
  let n = 0;
  const clock = new TestableClock("2027-02-20T09:00:00.250Z");
  const uc = createUseCases({
    store,
    clock,
    ids: { next: (prefix) => `${prefix}_${String(++n).padStart(4, "0")}` },
    secrets: { generate: () => "s".repeat(64) },
    cover: () => null,
  });
  return { store, clock, uc };
}

const TIMEOUT = Symbol("timeout");
const within = <T>(p: Promise<T>, ms = 200) =>
  Promise.race([p, new Promise<typeof TIMEOUT>((r) => setTimeout(() => r(TIMEOUT), ms))]);

describe("read lane (ADR-0022)", () => {
  it("answers reads and queries while a command holds the lane", async () => {
    const { store, uc } = setup();
    await uc.start();
    const olga = await uc.demoUser({}, "organizer", "olga");
    await uc.createJam({}, olga, JAM);

    let open!: () => void;
    store.gate = new Promise((r) => (open = r));
    const slow = uc.demoUser({}, "participant", "bob"); // held inside the lane, in its append

    expect(await within(uc.findUser(olga.id))).toMatchObject({ handle: "olga" });
    expect(await within(uc.getJam({}, null, "spring-jam"))).toMatchObject({ slug: "spring-jam" });
    expect(await within(uc.events(0))).not.toBe(TIMEOUT);

    open();
    store.gate = null;
    expect(await slow).toMatchObject({ handle: "bob" });
    expect(await uc.findUser((await slow).id)).toMatchObject({ handle: "bob" });
  });

  it("still sees events another writer appended to the store", async () => {
    const shared = new GatedStore();
    const a = setup(shared);
    const b = setup(shared);
    await a.uc.start();
    await b.uc.start();
    const olga = await a.uc.demoUser({}, "organizer", "olga");
    expect(await b.uc.findUser(olga.id)).toMatchObject({ handle: "olga" });
    await a.uc.createJam({}, olga, JAM);
    expect(await b.uc.getJam({}, null, "spring-jam")).toMatchObject({ slug: "spring-jam" });
  });

  it("applies a due transition before a query answers (ADR-0010)", async () => {
    const { clock, uc } = setup();
    await uc.start();
    const olga = await uc.demoUser({}, "organizer", "olga");
    await uc.createJam({}, olga, JAM);
    await uc.transition({}, olga, "spring-jam", "registration");
    clock.set(Temporal.Instant.from("2027-03-01T10:00:01Z"));
    expect(await uc.getJam({}, null, "spring-jam")).toMatchObject({ phase: "running" });
  });
});

describe("boot (ADR-0024)", () => {
  it("folds a log of several boot pages, prefetching the next page, like a live process", async () => {
    const store = new GatedStore();
    const first = setup(store);
    await first.uc.start();
    const olga = await first.uc.demoUser({}, "organizer", "olga");
    await first.uc.createJam({}, olga, JAM);
    for (let i = 0; i < 11_000; i++) await first.uc.demoUser({}, "participant", `p${i}`);
    const pages: number[] = [];
    const readAll = store.readAll.bind(store);
    store.readAll = async (after = 0, limit?: number) => {
      const page = await readAll(after, limit);
      pages.push(page.length);
      return page;
    };
    const { uc } = setup(store);
    await uc.start();
    expect(pages.slice(0, 3)).toEqual([5000, 5000, 1002]);
    expect(await uc.fingerprint()).toEqual(await first.uc.fingerprint());
    expect(await uc.events(0)).toEqual(await first.uc.events(0));
    expect(await uc.getJam({}, null, "spring-jam")).toMatchObject({ slug: "spring-jam" });
  });

  it("reads the log once to fill both the write index and the read model", async () => {
    const store = new GatedStore();
    const first = setup(store);
    await first.uc.start();
    const olga = await first.uc.demoUser({}, "organizer", "olga");
    await first.uc.createJam({}, olga, JAM);
    first.uc.close();

    const reads: number[] = [];
    const readAll = store.readAll.bind(store);
    store.readAll = async (after = 0, limit?: number) => {
      const page = await readAll(after, limit);
      reads.push(page.length);
      return page;
    };
    const { uc } = setup(store);
    await uc.start();
    expect(reads.filter((n) => n > 0)).toHaveLength(1);
    expect(await uc.getJam({}, null, "spring-jam")).toMatchObject({ slug: "spring-jam" });
    expect(await uc.findUser(olga.id)).toMatchObject({ handle: "olga" });
  });
});
