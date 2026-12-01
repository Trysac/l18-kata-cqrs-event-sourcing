# Change scenarios CS1-CS5

The same five business changes are applied to every kata, each as its own branch
`change/csN` merged after the base suite is green. They measure **what a change costs in each
architecture**: files and lines touched, tests broken, bounded contexts touched, CI minutes and
factory effort (`kata-metrics.v1`, group `change`).

| Id | Change | What it stresses | Contract delta |
|---|---|---|---|
| [CS1](CS1/issue.md) | New criterion "AI usage" with a weight configurable per jam | Model and reads | `aiUsageCriterion` on jams, reserved key `ai-usage`, rating rule |
| [CS2](CS2/issue.md) | The judge weight depends on the judge type (guest 3, staff 2) | Business rule in the core | `judgeType` on demo tokens, `judgeWeights` on jams |
| [CS3](CS3/issue.md) | New notification channel: HMAC-signed webhook | Extension by adapter or consumer | `POST /jams/{slug}/webhooks`, signature header |
| [CS4](CS4/issue.md) | Deadline extension that shifts later phases, respecting the time zone | Long flows and consistency | `POST /jams/{slug}/deadline-extensions`, `DeadlineExtended` |
| [CS5](CS5/issue.md) | Participant deletion (I9) | Distributed data and projections | `DELETE /participants/{id}`, `ParticipantDeleted` |

Rules for every scenario:

1. **Backward compatible.** After applying a CS, the 46 base scenarios still pass unchanged.
2. **Black box.** Each CS ships its own Hurl files in its folder; `make conformance` runs them
   after the base suite (`node scripts/conformance.ts --suite cs --target <url>` for a kata).
3. **One PR per CS.** The PR description copies the "Acceptance criteria" checklist and the
   measurement block below, filled in.

Measurement block (copy into the PR):

```yaml
change: CS1
files_touched: 0
lines_added: 0
lines_deleted: 0
contexts_touched: []        # jams, teams, submissions, evaluation, results, notifications
tests_broken_before_fix: 0  # existing tests that failed after the first compile
ci_minutes: 0
factory: { tokens_in: 0, tokens_out: 0, usd: 0, attempts_to_green: 0, human_interventions: 0 }
```
