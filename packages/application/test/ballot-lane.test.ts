// ADR-0023: ballot commands share the lane and their appends are group-committed; commands that
// create cross-stream facts still run alone. The log, the write index and the published feed stay
// in position order whatever the interleaving.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  ConcurrencyError,
  type AppendOptions,
  type AppendOutcome,
  type IndependentAppend,
  type StoredEvent,
  type StreamAppend,
} from "#eventstore/event-store.ts";
import { MemoryEventStore } from "#eventstore/memory-event-store.ts";
import { Lane } from "#application/lane.ts";
import { BALLOT_ATTEMPTS, createUseCases } from "#application/usecases.ts";
import { TestableClock } from "#shared/time.ts";
import { judgingJam } from "./judging-fixture.ts";

/** A memory store whose writes can be held open and that records what ran at the same time. */
class GatedStore extends MemoryEventStore {
  gate: Promise<void> | null = null;
  /** Milliseconds each write waits before it commits, consumed in order (interleavings). */
  delays: number[] = [];
  groups: number[] = [];
  inFlight = 0;
  maxInFlight = 0;
  private async held<T>(fn: () => Promise<T>): Promise<T> {
    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    try {
      if (this.gate) await this.gate;
      const ms = this.delays.shift() ?? 0;
      if (ms > 0) await new Promise((r) => setTimeout(r, ms));
      return await fn();
    } finally {
      this.inFlight--;
    }
  }
  override appendBatch(batch: StreamAppend[], opts?: AppendOptions): Promise<StoredEvent[]> {
    return this.held(() => super.appendBatch(batch, opts));
  }
  override appendEach(appends: IndependentAppend[]): Promise<AppendOutcome[]> {
    this.groups.push(appends.length);
    return this.held(() => super.appendEach(appends));
  }
}

const judging = (store = new GatedStore(), raters = 4) => judgingJam(store, raters);

const TIMEOUT = Symbol("timeout");
const within = <T>(p: Promise<T>, ms = 100) =>
  Promise.race([p, new Promise<typeof TIMEOUT>((r) => setTimeout(() => r(TIMEOUT), ms))]);

describe("lane (ADR-0023)", () => {
  const tick = () => new Promise((r) => setTimeout(r, 1));

  it("admits shared holders together and an exclusive one alone", async () => {
    const lane = new Lane();
    const log: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const a = lane.together(async () => (log.push("a"), held));
    const b = lane.together(async () => (log.push("b"), held));
    await tick();
    expect(lane.holders).toMatchObject({ shared: 2, exclusive: false });
    const x = lane.alone(async () => void log.push("x"));
    // fair: a shared request behind a waiting exclusive one waits for it
    const c = lane.together(async () => void log.push("c"));
    await tick();
    expect(log).toEqual(["a", "b"]);
    release();
    await Promise.all([a, b, x, c]);
    expect(log).toEqual(["a", "b", "x", "c"]);
    expect(lane.holders).toEqual({ shared: 0, exclusive: false, waiting: 0 });
  });

  it("releases the lane when a holder throws", async () => {
    const lane = new Lane();
    await expect(lane.alone(async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(lane.together(async () => Promise.reject(new Error("b")))).rejects.toThrow("b");
    expect(await lane.alone(async () => 1)).toBe(1);
  });
});

describe("ballot commands (ADR-0023)", () => {
  it("votes run together and commit in one group", async () => {
    const { store, uc, subs, voters } = await judging(new GatedStore(), 6);
    let open!: () => void;
    store.gate = new Promise((r) => (open = r));
    store.groups = [];
    const first = uc.castRating({}, voters[0]!, subs[0]!, { fun: 3 }); // its group is held open
    await new Promise((r) => setTimeout(r, 5));
    const rest = voters.slice(1).map((v, i) => uc.castRating({}, v, subs[i % 2]!, { fun: 4 }));
    await new Promise((r) => setTimeout(r, 5));
    store.gate = null;
    open();
    const done = await Promise.all([first, ...rest]);
    expect(done.every((r) => r.created)).toBe(true);
    // one statement for the first vote, one for the five decided while it was in flight
    expect(store.groups).toEqual([1, 5]);
  });

  it("a fact-creating command waits for the votes in flight and runs alone", async () => {
    const { store, uc, subs, voters } = await judging();
    let open!: () => void;
    store.gate = new Promise((r) => (open = r));
    store.maxInFlight = 0;
    const vote = uc.castRating({}, voters[0]!, subs[0]!, { fun: 3 });
    await new Promise((r) => setTimeout(r, 5));
    const register = uc.demoUser({}, "participant", "late");
    expect(await within(register)).toBe(TIMEOUT);
    store.gate = null;
    open();
    expect((await vote).created).toBe(true);
    expect(await register).toMatchObject({ handle: "late" });
    expect(store.maxInFlight).toBe(1);
  });

  it("two votes of one rater on one submission: both answered, decided in order", async () => {
    const { store, uc, subs, voters } = await judging();
    const [a, b] = await Promise.all([
      uc.castRating({}, voters[0]!, subs[0]!, { fun: 2 }),
      uc.castRating({}, voters[0]!, subs[0]!, { fun: 5 }),
    ]);
    expect([a.created, b.created]).toEqual([true, false]);
    expect(await store.streamVersion(`ballot-${voters[0]!.id}-${subs[0]!}`)).toBe(2);
    expect(await uc.getRating({}, voters[0]!, subs[0]!)).toMatchObject({ scores: { fun: 5 } });
  });

  it("a ballot that keeps losing its stream's race gives up after the bounded retries", async () => {
    const { store, uc, subs, voters } = await judging();
    let calls = 0;
    store.appendEach = async (appends) => {
      calls++;
      return appends.map((a) => new ConcurrencyError(a.streamId, a.expectedVersion, 99));
    };
    await expect(uc.castRating({}, voters[0]!, subs[0]!, { fun: 1 })).rejects.toBeInstanceOf(
      ConcurrencyError,
    );
    expect(calls).toBe(BALLOT_ATTEMPTS);
  });

  it("a vote waiting on a due transition runs alone after it (ADR-0010)", async () => {
    const { clock, uc, subs, voters } = await judging();
    clock.set(Temporal.Instant.from("2027-03-05T10:00:01Z")); // judging ended
    await expect(uc.castRating({}, voters[0]!, subs[0]!, { fun: 1 })).rejects.toMatchObject({
      code: "rating-closed",
    });
  });

  it("log, index and feed stay in position order under any interleaving (property)", async () => {
    const op = fc.oneof(
      fc.record({
        kind: fc.constant("vote" as const),
        rater: fc.nat(3),
        sub: fc.nat(1),
        fun: fc.integer({ min: 1, max: 5 }),
      }),
      fc.record({ kind: fc.constant("withdraw" as const), rater: fc.nat(3), sub: fc.nat(1) }),
      fc.record({ kind: fc.constant("register" as const), n: fc.nat(1000) }),
    );
    await fc.assert(
      fc.asyncProperty(
        fc.array(op, { minLength: 1, maxLength: 25 }),
        fc.array(fc.nat(3), { maxLength: 25 }),
        async (ops, delays) => {
          const { store, uc, subs, voters } = await judging(new GatedStore(), 4);
          store.delays = delays;
          await Promise.allSettled(
            ops.map((o) =>
              o.kind === "vote"
                ? uc.castRating({}, voters[o.rater]!, subs[o.sub]!, { fun: o.fun })
                : o.kind === "withdraw"
                  ? uc.withdrawRating({}, voters[o.rater]!, subs[o.sub]!)
                  : uc.demoUser({}, "participant", `p${o.n}`),
            ),
          );
          const log = await store.readAll(0);
          expect(log.map((e) => e.globalPosition)).toEqual(log.map((_, i) => i + 1));
          const feed = await uc.events(0);
          expect(feed.map((f) => f.seq)).toEqual(feed.map((_, i) => i + 1));
          // a fresh process over the same log publishes the same feed and the same counts
          const replay = createUseCases({
            store,
            clock: new TestableClock("2027-03-04T10:00:00Z"),
            ids: { next: (p) => p },
            secrets: { generate: () => "s" },
            cover: () => null,
          });
          await replay.start();
          expect(await replay.events(0)).toEqual(feed);
          expect(await replay.fingerprint()).toEqual(await uc.fingerprint());
          replay.close();
          uc.close();
        },
      ),
      { numRuns: 40 },
    );
  });
});
