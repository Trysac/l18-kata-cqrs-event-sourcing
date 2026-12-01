// Domain time: Temporal only (global in Node 24 and current browsers), never the wall clock.

/** Instant as stored in events: full precision, UTC. */
export const isoFull = (i: Temporal.Instant): string => i.toString();

/** Instant as shown in responses: second precision, floored. */
export const isoSecond = (i: Temporal.Instant | string): string =>
  (typeof i === "string" ? Temporal.Instant.from(i) : i)
    .round({ smallestUnit: "second", roundingMode: "floor" })
    .toString();

export const instant = (s: string): Temporal.Instant => Temporal.Instant.from(s);

export function parseInstant(value: string): Temporal.Instant | null {
  try {
    return Temporal.Instant.from(value);
  } catch {
    return null;
  }
}

export function isTimeZone(tz: string): boolean {
  try {
    Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(tz);
    return true;
  } catch {
    return false;
  }
}

export const before = (a: Temporal.Instant, b: Temporal.Instant) =>
  Temporal.Instant.compare(a, b) < 0;
export const after = (a: Temporal.Instant, b: Temporal.Instant) =>
  Temporal.Instant.compare(a, b) > 0;
export const notBefore = (a: Temporal.Instant, b: Temporal.Instant) => !before(a, b);
