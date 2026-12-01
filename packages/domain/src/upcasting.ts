// Upcasting (SPEC §7, ADR-0016): the log is immutable, so an old event shape is lifted to the current
// one on every read. Pure and Node-free; the store decorator applies it at the boundary.
import { toScoreList } from "./events.ts";

/** Current schema version per event type; a type not listed is at version 1. */
export const CURRENT_SCHEMA: Readonly<Record<string, number>> = { RatingCast: 2 };

export const schemaOf = (type: string): number => CURRENT_SCHEMA[type] ?? 1;

type Versioned = { type: string; schemaVersion: number; data: Record<string, unknown> };
type Step = (data: Record<string, unknown>) => Record<string, unknown>;

/** STEPS[type][v] lifts data from version v to v + 1. */
const STEPS: Record<string, Record<number, Step>> = {
  RatingCast: {
    // v1 → v2: scores record → list ordered by key
    1: (d) => ({ ...d, scores: toScoreList(d.scores as Record<string, number>) }),
  },
};

/**
 * Deciders emit the domain shape, which is each type's schema 1; `encode` lifts it to the schema the
 * store records. One translation chain serves writes and reads.
 */
export function encode(type: string, data: Record<string, unknown>): Versioned {
  return upcast({ type, schemaVersion: 1, data });
}

/** Lifts an event to its current schema; the input is not mutated, a current event is returned as is. */
export function upcast<E extends Versioned>(e: E): E {
  const target = schemaOf(e.type);
  if (e.schemaVersion > target) {
    throw new Error(`${e.type} schema ${e.schemaVersion} is newer than this code (${target})`);
  }
  if (e.schemaVersion === target) return e;
  let data = e.data;
  for (let v = e.schemaVersion; v < target; v++) {
    const step = STEPS[e.type]?.[v];
    if (!step) throw new Error(`no upcaster for ${e.type} schema ${v}`);
    data = step(data);
  }
  return { ...e, schemaVersion: target, data };
}
