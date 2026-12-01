// Time helpers shared by both implementations (Temporal, UTC, second precision in responses).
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

export const fromDate = (d: Date | string): Temporal.Instant =>
  Temporal.Instant.fromEpochMilliseconds(new Date(d).getTime());

export const toDate = (i: Temporal.Instant): Date => new Date(i.epochMilliseconds);

export const DEFAULT_TEST_CLOCK = "2027-03-01T12:00:00Z";

/** Injectable domain clock: fixed in test mode, system clock otherwise (domain.md §9). */
export class TestableClock {
  private fixed: Temporal.Instant | null;
  private readonly initial: Temporal.Instant | null;

  constructor(fixedAt: string | null) {
    this.initial = fixedAt ? Temporal.Instant.from(fixedAt) : null;
    this.fixed = this.initial;
  }

  now(): Temporal.Instant {
    return this.fixed ?? Temporal.Now.instant();
  }

  set(at: Temporal.Instant): void {
    this.fixed = at;
  }

  advance(isoDuration: string): void {
    const d = Temporal.Duration.from(isoDuration);
    if (d.sign < 0 || d.years || d.months || d.weeks) {
      throw new RangeError("only non-negative D/H/M/S durations are allowed");
    }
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
