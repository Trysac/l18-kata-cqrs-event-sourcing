# CS2 — The judge weight depends on the judge type (guest 3, staff 2)

**As** an organizer, **I want** invited guest judges to weigh more than staff judges, **so that**
the ranking reflects the jury the jam promised.

## Behaviour

- `POST /api/v1/auth/demo-token` accepts `judgeType: "staff" | "guest"` for role `judge`
  (default `staff`); `user.judgeType` echoes it (`null` for other roles). `judgeType` with any
  other role is `400 validation-failed`.
- Jams have `judgeWeights: { staff, guest }`, default `{ staff: 2, guest: 3 }`.
  `judgeWeight` (base field) stays and always equals `judgeWeights.staff`; a jam created with
  only `judgeWeight: n` gets `{ staff: n, guest: 3 }`.
- A rating's `weight` is the weight of the rater's judge type at the time of the rating
  (participants keep weight 1). Results (I7) use that weight.

## Acceptance criteria

- [ ] AC1 Guest and staff judge tokens; rating weights 3 and 2 with the defaults (`cs2-01`).
- [ ] AC2 Custom `judgeWeights` change the final ranking as in the numbers below (`cs2-02`).
- [ ] AC3 Base scenarios (judges without `judgeType`, weight 2) still pass.

## Worked numbers (cs2-02)

`judgeWeights = { staff: 1, guest: 4 }`, criterion `fun` (1), `minRatings = 1`.

| Submission | Ratings | v | R | score (C = 3.6) |
|---|---|---|---|---|
| S | guest judge 5 (w 4), staff judge 1 (w 1) | 5 | 21 / 5 = 4.2 | (21 + 18) / 10 = **3.9** |
| T | participant 3 (w 1) | 1 | 3 | (3 + 18) / 6 = **3.5** |
