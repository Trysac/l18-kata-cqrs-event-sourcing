// Domain time: Temporal only (global in Node 24 and current browsers), never the wall clock.

/** Instant as stored in events: full precision, UTC. */
export const isoFull = (i: Temporal.Instant): string => i.toString();

/** Instant as shown in responses: second precision, floored. */
export function isoSecond(i: Temporal.Instant | string): string {
  if (typeof i === "string") {
    const fast = utcSecond(i);
    if (fast !== null) return fast;
  }
  return (typeof i === "string" ? Temporal.Instant.from(i) : i)
    .round({ smallestUnit: "second", roundingMode: "floor" })
    .toString();
}

const UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?Z$/;
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * Fast path of `isoSecond` for the canonical UTC strings the log stores (`isoFull`): flooring to
 * the second is cutting the fraction. Parsing every stored instant with Temporal was ~15 % of the
 * 1 M-event boot (ADR-0024). Anything else (offsets, leap second, out-of-range fields) is left to
 * Temporal, so the result and the errors are Temporal's.
 */
function utcSecond(s: string): string | null {
  const m = UTC.exec(s);
  if (!m) return null;
  const [, y, mo, d, h, mi, se] = m as unknown as string[];
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = month === 2 && leap ? 29 : DAYS[month - 1];
  if (days === undefined || day < 1 || day > days) return null;
  if (Number(h) > 23 || Number(mi) > 59 || Number(se) > 59) return null;
  return `${s.slice(0, 19)}Z`;
}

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
