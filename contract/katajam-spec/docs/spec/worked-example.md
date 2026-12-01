# Worked example: final ranking of KJ-43

Scenario `conformance/hurl/43-results-final.hurl`. Criteria: `fun` (weight 2), `art` (weight 1).
`minRatings = 3`, `judgeWeight = 2`, `m = 5`. Raters: judges `j1`, `j2` (weight 2); participants
`c1`, `c2`, `pb`, `pc` (weight 1).

Rating value `value_r = (2·fun + art) / 3`.

| Submission | Ratings (rater: fun, art → value, weight) | v | R | ratings |
|---|---|---|---|---|
| A | j1: 5,4 → 14/3, 2 · c1: 4,4 → 4, 1 · pb: 5,5 → 5, 1 | 4 | (28/3 + 4 + 5) / 4 = **55/12 = 4.5833** | 3 |
| B | j1: 4,3 → 11/3, 2 · j2: 4,5 → 13/3, 2 · c1: 3,3 → 3, 1 · pc: 5,4 → 14/3, 1 | 6 | (71/3) / 6 = **71/18 = 3.9444** | 4 |
| C | c1: 5,5 → 5, 1 · c2: 4,3 → 11/3, 1 | 2 | **13/3 = 4.3333** | 2 → unranked |
| D | j1: 3,3 → 3, 2 · c1: 4,2 → 10/3, 1 · c2: 4,4 → 4, 1 | 4 | (40/3) / 4 = **10/3 = 3.3333** | 3 |

`C` (mean of R over ranked A, B, D) = (55/12 + 71/18 + 10/3) / 3 = 427/108 = 3.953704.

| Submission | score = (v·R + 5·C) / (v + 5) | Rounded | Rank |
|---|---|---|---|
| A | (55/3 + 2135/108) / 9 = 4115/972 | **4.2335** | 1 |
| B | (71/3 + 2135/108) / 11 = 4691/1188 | **3.9487** | 2 |
| D | (40/3 + 2135/108) / 9 = 3575/972 | **3.6780** | 3 |
| C | — | `null` | `null` |

Per-criterion means (weighted by rater weight): A fun 19/4 = 4.75, art 17/4 = 4.25;
B fun 24/6 = 4, art 23/6 = 3.8333.

Note how the Bayesian adjustment works: B has the most votes but a lower raw mean, so it stays
second; C has the second-best raw mean (4.3333) but only two ratings, so it is not ranked at all.
The reference implementation is `reference/src/scoring.ts`; `reference/test/scoring.test.ts`
checks these exact fractions.
