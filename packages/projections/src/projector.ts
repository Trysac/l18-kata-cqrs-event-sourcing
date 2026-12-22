// The projector (SPEC §6): the store subscription only signals; a serialized catch-up reads
// `readAll(position)` and applies it, so the read model never sees a gap or a duplicate.
import type { EventStore } from "#eventstore/event-store.ts";
import { createReadModel, type ReadModel } from "./read-model.ts";

const PAGE = 1000;

export class Projector {
  private unsubscribe: (() => void) | null = null;
  private running: Promise<void> = Promise.resolve();
  private pending = false;
  private waiters: { position: number; resolve: (ok: boolean) => void }[] = [];

  private readonly store: EventStore;
  private rm: ReadModel;

  constructor(store: EventStore, rm: ReadModel) {
    this.store = store;
    this.rm = rm;
  }

  get readModel(): ReadModel {
    return this.rm;
  }

  async start(): Promise<void> {
    this.unsubscribe ??= this.store.subscribe(() => void this.catchUp());
    await this.catchUp();
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const w of this.waiters.splice(0)) w.resolve(false);
  }

  /** Runs one catch-up after any in flight; signals that arrive meanwhile collapse into it. */
  catchUp(): Promise<void> {
    if (this.pending) return this.running;
    this.pending = true;
    this.running = this.running.then(async () => {
      this.pending = false;
      await fill(this.store, this.rm);
      this.notify();
    });
    return this.running;
  }

  /** Resolves true once the read model reaches `position`, false after `timeoutMs`. */
  waitFor(position: number, timeoutMs: number): Promise<boolean> {
    if (this.rm.position >= position) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter);
        resolve(false);
      }, timeoutMs);
      const waiter = {
        position,
        resolve: (ok: boolean) => {
          clearTimeout(timer);
          resolve(ok);
        },
      };
      this.waiters.push(waiter);
      void this.catchUp();
    });
  }

  /** Replays the whole log into a fresh read model and swaps it in. */
  async rebuild(): Promise<ReadModel> {
    await this.running;
    const fresh = createReadModel();
    await fill(this.store, fresh);
    this.rm = fresh;
    this.notify();
    return fresh;
  }

  private notify(): void {
    const ready = this.waiters.filter((w) => w.position <= this.rm.position);
    this.waiters = this.waiters.filter((w) => w.position > this.rm.position);
    for (const w of ready) w.resolve(true);
  }
}

async function fill(store: EventStore, rm: ReadModel): Promise<void> {
  for (;;) {
    const batch = await store.readAll(rm.position, PAGE);
    rm.apply(batch);
    if (batch.length < PAGE) return; // a short page was the head when read
  }
}
