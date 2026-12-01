# CS1 — New criterion "AI usage" with a weight configurable per jam

**As** an organizer of a jam that allows AI, **I want** judges and the community to rate how well
each team used AI, **so that** good use of AI is rewarded without penalizing teams that did not use it.

## Behaviour

- `POST /api/v1/jams` accepts `aiUsageCriterion: { enabled: boolean, weight: 1..10 }`.
  When `enabled`, the jam gets one more criterion `{ key: "ai-usage", name: "AI usage", weight }`
  appended after the declared criteria; reads return it in `criteria` and echo `aiUsageCriterion`.
- The key `ai-usage` is reserved: declaring it in `criteria` is `422 reserved-criterion-key`.
- A rating of a submission whose `aiDeclaration.used` is `true` MUST include `ai-usage`.
  A rating of a submission that did not use AI MUST NOT include it. Otherwise
  `422 criteria-mismatch`.
- Results (I7) use the criteria present in each rating: for a non-AI submission the value is the
  weighted mean of the other criteria. The per-criterion breakdown includes `ai-usage` only for
  submissions rated on it.

## Acceptance criteria

- [ ] AC1 A jam created with `aiUsageCriterion.enabled = true, weight = 3` lists `ai-usage`
      (weight 3) as its last criterion (`cs1-01`).
- [ ] AC2 `criteria` containing `ai-usage` is rejected with `422 reserved-criterion-key` (`cs1-01`).
- [ ] AC3 Rating rules for AI and non-AI submissions (`cs1-02`).
- [ ] AC4 Final ranking with the worked numbers below (`cs1-03`).
- [ ] AC5 The 46 base scenarios still pass.

## Worked numbers (cs1-03)

Criteria `fun` (1) + `ai-usage` (3), `minRatings = 1`, one community rating each.

| Submission | Scores | value | score (C = 4.125, m = 5, v = 1) |
|---|---|---|---|
| AI | fun 2, ai-usage 5 | (2 + 15) / 4 = 4.25 | (4.25 + 20.625) / 6 = **4.1458** |
| Plain | fun 4 | 4 | (4 + 20.625) / 6 = **4.1042** |
