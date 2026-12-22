// In-memory EventStore: fast tests, the replay viewer and bounded asOf replays.
import {
  checkBatch,
  ConcurrencyError,
  Listeners,
  nowIso,
  type AppendOptions,
  type AppendOutcome,
  type EventStore,
  type IndependentAppend,
  type NewEvent,
  type Snapshot,
  type StoredEvent,
  type StreamAppend,
} from "./event-store.ts";

export class MemoryEventStore implements EventStore {
  private readonly all: StoredEvent[] = [];
  private readonly streams = new Map<string, StoredEvent[]>();
  private readonly snapshots = new Map<string, Snapshot>();
  private readonly listeners = new Listeners();

  /** Loads already-stored events (seed NDJSON, frozen corpora) without re-numbering them. */
  static from(events: StoredEvent[]): MemoryEventStore {
    const s = new MemoryEventStore();
    for (const e of events) {
      s.all.push(e);
      const list = s.streams.get(e.streamId) ?? [];
      list.push(e);
      s.streams.set(e.streamId, list);
    }
    return s;
  }

  async append(
    streamId: string,
    expectedVersion: number,
    events: NewEvent[],
    opts?: AppendOptions,
  ) {
    return this.appendBatch([{ streamId, expectedVersion, events }], opts);
  }

  async appendEach(appends: IndependentAppend[]): Promise<AppendOutcome[]> {
    checkBatch(appends);
    const out: AppendOutcome[] = [];
    const all: StoredEvent[] = [];
    for (const a of appends) {
      const actual = this.streams.get(a.streamId)?.length ?? 0;
      if (actual !== a.expectedVersion) {
        out.push(new ConcurrencyError(a.streamId, a.expectedVersion, actual));
        continue;
      }
      const stored = this.insert([a], a.recordedAt ?? nowIso());
      out.push(stored);
      all.push(...stored);
    }
    this.listeners.emit(all);
    return out;
  }

  async appendBatch(batch: StreamAppend[], opts: AppendOptions = {}): Promise<StoredEvent[]> {
    checkBatch(batch);
    for (const b of batch) {
      const actual = this.streams.get(b.streamId)?.length ?? 0;
      if (actual !== b.expectedVersion) {
        throw new ConcurrencyError(b.streamId, b.expectedVersion, actual);
      }
    }
    const out = this.insert(batch, opts.recordedAt ?? nowIso());
    this.listeners.emit(out);
    return out;
  }

  private insert(batch: StreamAppend[], recordedAt: string): StoredEvent[] {
    const out: StoredEvent[] = [];
    for (const b of batch) {
      const list = this.streams.get(b.streamId) ?? [];
      for (const e of b.events) {
        const stored: StoredEvent = {
          globalPosition: this.all.length + 1,
          streamId: b.streamId,
          streamVersion: list.length + 1,
          type: e.type,
          schemaVersion: e.schemaVersion ?? 1,
          data: structuredClone(e.data),
          metadata: structuredClone(e.metadata ?? {}),
          recordedAt,
        };
        list.push(stored);
        this.all.push(stored);
        out.push(stored);
      }
      this.streams.set(b.streamId, list);
    }
    return out;
  }

  async readStream(streamId: string, fromVersion = 1): Promise<StoredEvent[]> {
    return (this.streams.get(streamId) ?? []).slice(Math.max(0, fromVersion - 1));
  }

  async readAll(fromPosition = 0, limit = Number.MAX_SAFE_INTEGER): Promise<StoredEvent[]> {
    return this.all.slice(fromPosition, fromPosition + limit);
  }

  async streamVersion(streamId: string): Promise<number> {
    return this.streams.get(streamId)?.length ?? 0;
  }

  async headPosition(): Promise<number> {
    return this.all.length;
  }

  async saveSnapshot(snapshot: Snapshot): Promise<void> {
    this.snapshots.set(snapshot.streamId, structuredClone(snapshot));
  }

  async loadSnapshot(streamId: string): Promise<Snapshot | null> {
    const s = this.snapshots.get(streamId);
    return s ? structuredClone(s) : null;
  }

  async deleteSnapshots(): Promise<void> {
    this.snapshots.clear();
  }

  subscribe(listener: (events: StoredEvent[]) => void): () => void {
    return this.listeners.add(listener);
  }
}
