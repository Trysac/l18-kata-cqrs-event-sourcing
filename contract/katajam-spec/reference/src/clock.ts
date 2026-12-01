// Injectable domain clock (docs/spec/domain.md §9). In test mode it is fixed and moved through
// /__test__/clock; otherwise it follows the system clock.
export const DEFAULT_TEST_CLOCK = "2027-03-01T12:00:00Z";

export class Clock {
  private fixed: Temporal.Instant | null;
  private readonly initial: Temporal.Instant | null;

  constructor(fixedAt: string | null) {
    this.initial = fixedAt ? Temporal.Instant.from(fixedAt) : null;
    this.fixed = this.initial;
  }

  now(): Temporal.Instant {
    return this.fixed ?? Temporal.Now.instant();
  }

  set(at: string): void {
    this.fixed = Temporal.Instant.from(at);
  }

  advance(isoDuration: string): void {
    const d = Temporal.Duration.from(isoDuration);
    if (d.sign < 0 || d.years || d.months || d.weeks) {
      throw new RangeError("only non-negative D/H/M/S durations are allowed");
    }
    // Days in an ISO duration are taken as 24 h: the domain clock is a UTC instant.
    this.fixed = this.now().add({
      hours: d.days * 24 + d.hours,
      minutes: d.minutes,
      seconds: d.seconds,
      milliseconds: d.milliseconds,
    });
  }

  reset(): void {
    this.fixed = this.initial;
  }
}

/** RFC 3339 UTC with Z suffix and second precision, as every response must use. */
export function iso(i: Temporal.Instant): string {
  return i.round({ smallestUnit: "second", roundingMode: "floor" }).toString();
}

export function parseInstant(value: string): Temporal.Instant | null {
  try {
    return Temporal.Instant.from(value);
  } catch {
    return null;
  }
}

export function isTimeZone(tz: string): boolean {
  try {
    Temporal.Now.zonedDateTimeISO(tz);
    return true;
  } catch {
    return false;
  }
}
