// EventStore port (SPEC §4). Generic: knows nothing about KataJam.

export type Json = Record<string, unknown>;

export interface NewEvent {
  type: string;
  schemaVersion?: number;
  data: Json;
  metadata?: Json;
}

export interface StoredEvent {
  globalPosition: number;
  streamId: string;
  streamVersion: number;
  type: string;
  schemaVersion: number;
  data: Json;
  metadata: Json;
  recordedAt: string;
}

export interface StreamAppend {
  streamId: string;
  /** Number of events the writer saw in the stream (0 = the stream must not exist yet). */
  expectedVersion: number;
  events: NewEvent[];
}

/** One single-stream append of `appendEach`, with its own recorded instant. */
export interface IndependentAppend extends StreamAppend {
  recordedAt?: string;
}

/** Outcome of one append of `appendEach`: its stored events, or the conflict that rejected it. */
export type AppendOutcome = StoredEvent[] | ConcurrencyError;

export interface AppendOptions {
  /** Instant stamped on every event of the append (domain clock); defaults to the wall clock. */
  recordedAt?: string;
}

export interface Snapshot {
  streamId: string;
  streamVersion: number;
  /** Version of the state shape; a snapshot with another shape is ignored and rebuilt. */
  snapshotVersion: number;
  state: Json;
}

export type Listener = (events: StoredEvent[]) => void;

export interface EventStore {
  append(
    streamId: string,
    expectedVersion: number,
    events: NewEvent[],
    opts?: AppendOptions,
  ): Promise<StoredEvent[]>;
  /** All-or-nothing append across streams; one stale expected version rejects the batch. */
  appendBatch(batch: StreamAppend[], opts?: AppendOptions): Promise<StoredEvent[]>;
  /**
   * Group commit (ADR-0023): independent single-stream appends in one round-trip. Each one is
   * accepted or rejected on its own expected version (a stale one does not reject the others);
   * accepted ones are committed together, in array order, so the global positions stay in log
   * order for readers. A stream may appear only once per call.
   */
  appendEach(appends: IndependentAppend[]): Promise<AppendOutcome[]>;
  readStream(streamId: string, fromVersion?: number): Promise<StoredEvent[]>;
  /** Events with globalPosition > fromPosition, in global order. */
  readAll(fromPosition?: number, limit?: number): Promise<StoredEvent[]>;
  streamVersion(streamId: string): Promise<number>;
  headPosition(): Promise<number>;
  saveSnapshot(snapshot: Snapshot): Promise<void>;
  loadSnapshot(streamId: string): Promise<Snapshot | null>;
  deleteSnapshots(): Promise<void>;
  /** Called after each committed append; returns the unsubscribe function. */
  subscribe(listener: Listener): () => void;
}

export class ConcurrencyError extends Error {
  readonly streamId: string;
  readonly expectedVersion: number;
  readonly actualVersion: number;
  constructor(streamId: string, expectedVersion: number, actualVersion: number) {
    super(`stream ${streamId} is at version ${actualVersion}, expected ${expectedVersion}`);
    this.name = "ConcurrencyError";
    this.streamId = streamId;
    this.expectedVersion = expectedVersion;
    this.actualVersion = actualVersion;
  }
}

/** Fan-out helper shared by the adapters. A failing listener never breaks the writer. */
export class Listeners {
  private readonly set = new Set<Listener>();
  add(l: Listener): () => void {
    this.set.add(l);
    return () => this.set.delete(l);
  }
  emit(events: StoredEvent[]): void {
    if (events.length === 0) return;
    for (const l of this.set) {
      try {
        l(events);
      } catch {
        // projections catch up from their checkpoint; a listener error must not undo a commit
      }
    }
  }
}

export const nowIso = (): string => new Date().toISOString();

export function checkBatch(batch: StreamAppend[]): void {
  const ids = new Set<string>();
  for (const b of batch) {
    if (ids.has(b.streamId)) throw new Error(`stream ${b.streamId} appears twice in one batch`);
    ids.add(b.streamId);
  }
}
