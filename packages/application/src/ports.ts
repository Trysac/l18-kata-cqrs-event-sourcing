// Driven ports of the application (ADR-0012). The event store is the only repository; the write
// side keeps its own index of the log and the read side is served by the projections.

export interface Clock {
  now(): Temporal.Instant;
}

export interface IdGenerator {
  next(prefix: string): string;
}

/** CS3: unguessable webhook secrets (at least 32 characters). */
export interface SecretGenerator {
  generate(): string;
}

/** CS5: SHA-256 of a text as lowercase hex (the pseudonym of a deleted profile derives from it). */
export interface Hasher {
  sha256Hex(text: string): string;
}

export interface UnitContext {
  /** W3C trace context of the request; copied into the metadata of every event of the command. */
  traceparent?: string;
}

/** Integration side: e-mail and webhooks. Called by the dispatcher after the append. */
export interface Notifier {
  notify(event: Record<string, unknown>): Promise<void>;
}

export interface Page<T> {
  items: T[];
  /** Key of the last item when more items follow; the REST adapter signs it. */
  lastKey: string | null;
  keys: string[];
}
