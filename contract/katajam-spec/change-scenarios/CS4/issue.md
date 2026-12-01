# CS4 — Deadline extension that shifts later phases, respecting the time zone

**As** an organizer, **I want** to extend the submission deadline when something goes wrong (an
outage, a holiday), **so that** teams get the time back and judging moves accordingly.

## Behaviour

- `POST /api/v1/jams/{slug}/deadline-extensions` (owner only) with
  `{ extendBy: { days?, hours?, minutes? }, reason }` (at least one unit).
- Allowed while the jam is `draft`, `registration` or `running` (including the grace period);
  later → `409 extension-not-allowed`.
- `submissionDeadline` and every later instant (`judgingEndsAt`) move by the same amount:
  `days` are **calendar days in the jam time zone** (the local wall-clock time is kept across a
  DST change), `hours` and `minutes` are exact durations added after the days; at least one unit must be
  greater than zero (`400 validation-failed`). `startsAt` does
  not move.
- The jam lists every applied extension in `extensions: [{ extendBy, reason, at }]` and publishes
  `dev.katajam.jams.DeadlineExtended.v1`.
- Submissions already accepted keep their `late` flag; new versions are judged against the new
  deadline.

## Acceptance criteria

- [ ] AC1 `+2 h` while running moves both instants by 2 h; a submission at the old
      `deadline + grace + 1 min` is accepted on time (`cs4-01`).
- [ ] AC2 `+1 day` in `America/New_York` across the DST start (2027-03-14): deadline
      `2027-03-13T23:00:00Z` (18:00 EST) becomes `2027-03-14T22:00:00Z` (18:00 EDT), 23 h later (`cs4-02`).
- [ ] AC3 After `submissions_closed` → 409; non-owner → 403; empty `extendBy` → 400 (`cs4-03`).
