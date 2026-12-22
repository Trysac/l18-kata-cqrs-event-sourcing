// Log dispatcher (ADR-0012): a cursor on the published sequence hands each event to every notifier
// once, in order; a failing notifier leaves the cursor before its event so the next run retries it.
import { describe, expect, it } from "vitest";
import {
  LogDispatcher,
  LogNotifier,
  type PublishedLog,
} from "#adapters/notifications/dispatcher.ts";

class Log implements PublishedLog {
  readonly entries: { seq: number; event: Record<string, unknown> }[] = [];
  add(type: string) {
    this.entries.push({ seq: this.entries.length + 1, event: { type } });
  }
  async events(after: number) {
    return this.entries.filter((e) => e.seq > after);
  }
}

describe("log dispatcher", () => {
  it("hands every event after the cursor to the notifiers in order, once", async () => {
    const log = new Log();
    const seen: string[] = [];
    const d = new LogDispatcher(log, [{ notify: async (e) => void seen.push(String(e.type)) }]);
    log.add("A");
    log.add("B");
    await d.dispatch();
    await d.dispatch();
    expect(seen).toEqual(["A", "B"]);
    expect(d.position).toBe(2);
  });

  it("starts from the given position and can be rewound", async () => {
    const log = new Log();
    log.add("old");
    log.add("new");
    const seen: string[] = [];
    const d = new LogDispatcher(log, [{ notify: async (e) => void seen.push(String(e.type)) }], 1);
    await d.dispatch();
    expect(seen).toEqual(["new"]);
    await d.rewind(0);
    await d.dispatch();
    expect(seen).toEqual(["new", "old", "new"]);
  });

  it("retries a failed event on the next dispatch; a rejected run does not poison later ones", async () => {
    const log = new Log();
    log.add("A");
    let failures = 1;
    const seen: string[] = [];
    const flaky = {
      async notify(e: Record<string, unknown>) {
        if (failures-- > 0) throw new Error("transient");
        seen.push(String(e.type));
      },
    };
    const d = new LogDispatcher(log, [flaky]);
    await expect(d.dispatch()).rejects.toThrow("transient");
    expect(d.position).toBe(0);
    await d.dispatch();
    expect(seen).toEqual(["A"]);
    expect(d.position).toBe(1);
  });

  it("serializes concurrent dispatches so no event is handed over twice", async () => {
    const log = new Log();
    for (const t of ["A", "B", "C"]) log.add(t);
    const seen: string[] = [];
    const d = new LogDispatcher(log, [
      {
        notify: async (e) => {
          await new Promise((r) => setTimeout(r, 1));
          seen.push(String(e.type));
        },
      },
    ]);
    await Promise.all([d.dispatch(), d.dispatch(), d.dispatch()]);
    expect(seen).toEqual(["A", "B", "C"]);
  });

  it("collapses calls into one run in flight and one queued, and still covers each call (E127)", async () => {
    const log = new Log();
    let reads = 0;
    const counted: PublishedLog = {
      events: (after) => {
        reads++;
        return log.events(after);
      },
    };
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const seen: string[] = [];
    const d = new LogDispatcher(counted, [
      {
        notify: async (e) => {
          if (e.type === "A") await gate; // the first run stalls on A
          seen.push(String(e.type));
        },
      },
    ]);
    log.add("A");
    const first = d.dispatch();
    await new Promise((r) => setTimeout(r, 0)); // the first run has read [A] and waits
    log.add("B"); // published while the first run is in flight
    const calls = Array.from({ length: 1000 }, () => d.dispatch());
    release();
    await Promise.all([first, ...calls]);
    expect(seen).toEqual(["A", "B"]); // B reached by the queued run every later call shares
    expect(reads).toBe(2);
  });
});

describe("log notifier", () => {
  it("keeps the last 1000 events", async () => {
    const n = new LogNotifier();
    for (let i = 0; i < 1001; i++) await n.notify({ i });
    expect(n.sent).toHaveLength(1000);
    expect(n.sent[0]).toEqual({ i: 1 });
  });
});
