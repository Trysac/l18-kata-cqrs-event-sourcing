// Store decorator (ADR-0006, ADR-0017): personal fields are sealed on the way into the log and
// opened on the way out, so the raw log only ever holds envelopes and every reader (write-side
// index, projector, stream inspection) sees plaintext, or `[erased]` once the key is gone.
import type { EventStore, NewEvent, StoredEvent } from "#eventstore/event-store.ts";
import { ERASED, type Envelope, type PersonalDataVault } from "./ports.ts";

/** Which fields of which event types are personal, and whose key seals them. */
export const PERSONAL_FIELDS: Readonly<
  Record<string, { owner: string; fields: readonly string[] }>
> = {
  ParticipantRegistered: { owner: "participantId", fields: ["handle"] },
};

export const isEnvelope = (v: unknown): v is Envelope =>
  typeof v === "object" &&
  v !== null &&
  (v as { enc?: unknown }).enc === "v1" &&
  typeof (v as { kid?: unknown }).kid === "string";

/**
 * Inspection view (SPEC §10): sealed fields stay envelopes, never plaintext; an envelope whose key
 * was erased reads `[erased]`.
 */
export function redactPersonal(e: StoredEvent, vault: PersonalDataVault): StoredEvent {
  const spec = PERSONAL_FIELDS[e.type];
  if (!spec) return e;
  const data = { ...e.data };
  for (const f of spec.fields) {
    const v = data[f];
    if (isEnvelope(v) && vault.isErased(v)) data[f] = ERASED;
  }
  return { ...e, data };
}

export function personalDataStore(inner: EventStore, vault: PersonalDataVault): EventStore {
  const seal = (e: NewEvent): NewEvent => {
    const spec = PERSONAL_FIELDS[e.type];
    if (!spec) return e;
    const owner = String(e.data[spec.owner]);
    const data = { ...e.data };
    for (const f of spec.fields) {
      const v = data[f];
      if (typeof v === "string") data[f] = vault.seal(owner, v);
    }
    return { ...e, data };
  };
  const open = (e: StoredEvent): StoredEvent => {
    const spec = PERSONAL_FIELDS[e.type];
    if (!spec) return e;
    const data = { ...e.data };
    for (const f of spec.fields) {
      const v = data[f];
      if (isEnvelope(v)) data[f] = vault.open(v);
    }
    return { ...e, data };
  };
  const out = (events: StoredEvent[]) => events.map(open);
  return {
    append: async (streamId, expected, events, opts) =>
      out(await inner.append(streamId, expected, events.map(seal), opts)),
    appendBatch: async (batch, opts) =>
      out(
        await inner.appendBatch(
          batch.map((b) => ({ ...b, events: b.events.map(seal) })),
          opts,
        ),
      ),
    appendEach: async (appends) =>
      (await inner.appendEach(appends.map((a) => ({ ...a, events: a.events.map(seal) })))).map(
        (r) => (Array.isArray(r) ? out(r) : r),
      ),
    readStream: async (...a) => out(await inner.readStream(...a)),
    readAll: async (...a) => out(await inner.readAll(...a)),
    streamVersion: (id) => inner.streamVersion(id),
    headPosition: () => inner.headPosition(),
    saveSnapshot: (s) => inner.saveSnapshot(s),
    loadSnapshot: (id) => inner.loadSnapshot(id),
    deleteSnapshots: () => inner.deleteSnapshots(),
    subscribe: (listener) => inner.subscribe((events) => listener(out(events))),
  };
}
