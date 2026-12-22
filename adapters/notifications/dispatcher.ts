// Integration dispatcher (ADR-0012): the log itself is the outbox. A cursor on the published-event
// sequence hands every CloudEvent after it to the notifiers in order, then advances. The cursor
// lives in memory: a restart starts from the head of the log (delivery is at least once while the
// process runs; a durable cursor is a docker-phase task).
import type { Notifier } from "#application/ports.ts";

export interface PublishedLog {
  events(after: number): Promise<{ seq: number; event: Record<string, unknown> }[]>;
}

/** Durable storage of the cursor (Redis in the Docker phase, ADR-0021). */
export interface CursorStore {
  load(): Promise<number | null>;
  save(seq: number): Promise<void>;
}

export class LogDispatcher {
  private readonly log: PublishedLog;
  private readonly notifiers: Notifier[];
  private running: Promise<void> = Promise.resolve();
  private queued: Promise<void> | null = null;
  private cursor: number;
  private readonly store: CursorStore | undefined;

  constructor(log: PublishedLog, notifiers: Notifier[], from = 0, store?: CursorStore) {
    this.log = log;
    this.notifiers = notifiers;
    this.cursor = from;
    this.store = store;
  }

  /** Sequence number of the last event handed to every notifier. */
  get position(): number {
    return this.cursor;
  }

  /** Moves the cursor (reset: the log starts over). */
  async rewind(to: number): Promise<void> {
    this.cursor = to;
    await this.store?.save(to);
  }

  /**
   * Dispatches the events after the cursor; runs are serialized so each event is handed over
   * once. A failing notifier stops the run before the cursor passes its event, so the next
   * dispatch retries it. The chain continues from a settled promise.
   *
   * Calls are collapsed (E127): at most one run in flight and one queued. A call made while a run
   * is queued shares that run, which has not started yet and so still covers every event
   * published before the call. Without this, one run chained per HTTP response grew without
   * bound under load (55 k pending responses retained after 90 s at 200 VU).
   */
  dispatch(): Promise<void> {
    if (this.queued) return this.queued;
    const run = this.running.then(() => {
      this.queued = null;
      return this.drain();
    });
    this.queued = run;
    this.running = run.catch(() => undefined);
    return run;
  }

  private async drain(): Promise<void> {
    for (const { seq, event } of await this.log.events(this.cursor)) {
      for (const n of this.notifiers) await n.notify(event);
      this.cursor = seq;
      await this.store?.save(seq);
    }
  }
}

/** E-mail notifications are rendered and logged locally; SMTP (Mailpit) is a Docker-phase task. */
export class LogNotifier implements Notifier {
  readonly sent: Record<string, unknown>[] = [];
  async notify(event: Record<string, unknown>): Promise<void> {
    if (this.sent.length >= 1000) this.sent.shift();
    this.sent.push(event);
  }
}
