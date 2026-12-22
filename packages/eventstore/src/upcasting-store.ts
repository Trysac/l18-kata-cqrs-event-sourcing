// Store decorator (ADR-0016): every event read or delivered to a subscriber passes through the
// upcaster, so readers only ever see current schemas. Writes and the raw log are untouched.
import type { EventStore, StoredEvent } from "./event-store.ts";

export function upcastingStore(
  inner: EventStore,
  upcast: (e: StoredEvent) => StoredEvent,
): EventStore {
  const up = (events: StoredEvent[]) => events.map(upcast);
  return {
    append: async (...a) => up(await inner.append(...a)),
    appendBatch: async (...a) => up(await inner.appendBatch(...a)),
    appendEach: async (a) => (await inner.appendEach(a)).map((r) => (Array.isArray(r) ? up(r) : r)),
    readStream: async (...a) => up(await inner.readStream(...a)),
    readAll: async (...a) => up(await inner.readAll(...a)),
    streamVersion: (id) => inner.streamVersion(id),
    headPosition: () => inner.headPosition(),
    saveSnapshot: (s) => inner.saveSnapshot(s),
    loadSnapshot: (id) => inner.loadSnapshot(id),
    deleteSnapshots: () => inner.deleteSnapshots(),
    subscribe: (listener) => inner.subscribe((events) => listener(up(events))),
  };
}
