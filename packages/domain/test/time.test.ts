// isoSecond's fast path for canonical UTC strings (ADR-0024) must agree with Temporal exactly,
// and leave every other input (and every error) to Temporal.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { isoSecond } from "#domain/time.ts";

const viaTemporal = (s: string) =>
  Temporal.Instant.from(s).round({ smallestUnit: "second", roundingMode: "floor" }).toString();

const outcome = (f: () => string) => {
  try {
    return f();
  } catch (e) {
    return (e as Error).name;
  }
};

describe("isoSecond", () => {
  it("agrees with Temporal on stored instants of any precision (property)", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: -2n * 10n ** 18n, max: 10n ** 19n }),
        fc.integer({ min: 0, max: 9 }),
        (ns, digits) => {
          const s = Temporal.Instant.fromEpochNanoseconds(ns).toString(
            digits === 0 ? { smallestUnit: "second" } : { fractionalSecondDigits: digits as 1 },
          );
          expect(isoSecond(s)).toBe(viaTemporal(s));
          expect(isoSecond(Temporal.Instant.from(s))).toBe(viaTemporal(s));
        },
      ),
      { numRuns: 2000 },
    );
  });

  it.each([
    "2028-02-29T23:59:59.999Z",
    "2027-02-29T10:00:00Z",
    "2100-02-29T10:00:00Z",
    "2000-02-29T10:00:00Z",
    "2027-04-31T10:00:00Z",
    "2027-13-01T10:00:00Z",
    "2027-00-10T10:00:00Z",
    "2027-03-00T10:00:00Z",
    "2027-03-04T24:00:00Z",
    "2027-03-04T23:60:00Z",
    "2027-12-31T23:59:60Z",
    "2027-03-04T10:00:00.5+02:00",
    "2027-03-04T10:00:00z",
    "2027-03-04 10:00:00Z",
    "2027-03-04T10:00:00.1234567891Z",
    "not a date",
  ])("%s: same result or error as Temporal", (s) => {
    expect(outcome(() => isoSecond(s))).toBe(outcome(() => viaTemporal(s)));
  });
});
