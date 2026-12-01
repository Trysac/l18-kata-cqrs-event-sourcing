# ADR-0010: Lazy scheduled phase transitions, committed before the command

- Status: accepted
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Context
Jams move through phases at schedule times (start, deadline plus grace, judging end). There is no
scheduler process, and the reference oracle refreshes the jam on access.

## Decision
- Before any command or read touching a jam, the handler calls `refreshDue(jam, now)`; when due,
  `refreshJam` emits the missed transitions (with `SubmissionLocked` and `ResultsPublished` where
  they apply), each stamped at its scheduled time, not at `now`.
- The refresh is appended in its own transaction before the command runs, so a rejected command
  never rolls back a transition that already happened.

## Consequences
- Event history matches the schedule whatever the access pattern (invariant I1).
- A jam nobody touches stays in its old phase in storage until the next access; reads refresh too.
