# Review resolution — l18-kata-cqrs-event-sourcing, 2026-12-01

How each finding of the three T10 reviews was handled before the `v1.0.0` tag (tagged after the fresh closing review PASS, T18).

| Review | Author | Verdict |
|---|---|---|
| [Architecture + spec](2026-12-01-architecture-spec.md) | independent subagent, read-only | architecture holds; release not ready until A1-A4 and A6 are closed |
| [Code](2026-12-01-code.md) | independent subagent, read-only | no Critical; C1-C3 before the tag, C4 after the OpenAPI check |
| [Security](2026-12-01-security.md) | inline self-review (subagent cap 12/12 reached) | no Critical or High; S1 before untrusted organizers |

Dispositions: **fixed** (changed in this branch), **dismissed** (checked, not a defect), **debt** (tracked
in `odd/tasks/l18.md`), **accepted** (kept for the kata, no row).

## Architecture + spec

| ID | Severity | Disposition | Evidence |
|---|---|---|---|
| A1 | Medium | fixed | the README comparison now counts both katas as non-blank lines without comment-only lines: L13 5,862 / 36, L18 5,157 / 42; the measurements table gives both L18 counts |
| A2 | Medium | fixed | SPEC §4 and S4 now describe the code: `metadata` carries a random `commandId`, `actor`, `traceparent`; `Idempotency-Key` is the chassis response cache |
| A3 | Medium | fixed | viewer size 694,877 B; coverage 94.35 % and 5,499 lines from the regenerated metrics; seed rebuild measured with `pnpm kata es:rebuild leaderboard_live --seed` (12 ms, one run) and labelled with its command |
| A4 | Medium | fixed | mutation row relabelled "deciders (domain)" (`stryker.config.mjs:13`) |
| A5 | Medium | fixed (doc) | `docs/ARCHITECTURE.md` names the CLI as a second composition root; a depcruise rule for `cli/` is not added (see A10) |
| A6 | Medium | fixed | CHANGELOG, development report, three reviews, tracking phase, task-file branch line land with T10; the `v1.0.0` tag followed the fresh closing review PASS (T18); empty `sessions.jsonl` / `phases.jsonl` are left empty rather than invented |
| A7 | Low | fixed | SPEC §3 unit list: `adapters/{rest,pg,crypto,notifications}`, CLI as second composition root |
| A8 | Low | fixed | ADR-0004 status: "amended by ADR-0012, ADR-0015" |
| A9 | Low | fixed | ADR-0012 (overruled in part), 0013, 0014, 0016 (confirmed) status lines record the delegated review |
| A10 | Low | debt | narrow the `projections-only-domain` type-only exception and add a `cli/` rule; tracked with the hardening row |

## Code

| ID | Severity | Disposition | Evidence |
|---|---|---|---|
| C1 | Medium | debt | webhook give-ups and queue overflow are silent (`adapters/notifications/webhook.ts:82,110`); log, expose `dropped`, dead-letter record; hardening row |
| C2 | Medium | debt | `pg-event-store.ts` attributes a 23505 conflict to `batch[0]`. Unreachable today: commands are serialised per process and PGlite has one connection, so the version pre-check fires first. Relevant for the durable multi-writer store (Docker phase); hardening row |
| C3 | Medium | fixed | `withdrawRating` authorizes before the lookup: RED `2c505e8`, GREEN `0ec98c6` |
| C4 | Medium | dismissed | the contract makes `GET /participants/{participantId}` public: global `security: []` (`katajam.openapi.yaml:46`) and no operation-level security (`:537-547`) |
| L1 | Low | accepted | projector model swap after `rebuild`; commits are serialised |
| L2 | Low | accepted | unknown cursor restarts paging; the contract does not define a stale-cursor error |
| L3 | Low | debt | duplicate of S1 |
| L4 | Low | accepted | mixed inclusive/exclusive boundaries; the 59 conformance files pass; a single convention is a later cleanup |
| L5 | Low | accepted | positivity enforced by the contract schema at the REST boundary |
| L6 | Low | accepted | score bounds enforced by the contract schema |
| L7 | Low | accepted | `asOf` replays the log in memory; "bounded" refers to the instant, not the cost; ADR-0014 states the cost |
| L8 | Low | accepted | `eventsPerSecond` on a 0 ms run is a measurement script edge |
| L9 | Low | accepted | `upcasting-store.ts` is under the per-package gate, which passes (eventstore 92.54 %) |
| L10 | Low | accepted | snapshots outside the load path are recorded in ADR-0020 |

## Security

| ID | Severity | Disposition | Evidence |
|---|---|---|---|
| S1 | Medium | debt | webhook URLs may target internal hosts; deny private and link-local ranges before untrusted organizers; hardening row |
| S2 | Low | accepted | kid collision ≈ 2^-32 at 65,000 participants |
| S3 | Low | accepted | 500 handler logs the error object to stderr; no input-built message found |

## Process notes

- The security review and the closing diff-review were written inline: the session reached its
  subagent cap (12 of 12). An independent security pass is advised before the repository goes public
  (T11).
- The inline closing diff-review found no Critical or High finding but is recorded as debt, not
  PASS; the fresh review of `16e476b..11d9a11` plus SPEC returned PASS on 2026-12-01 and `v1.0.0` was tagged (T18).
- The architecture reviewer rewrote `metrics/kata-metrics.json` by running a non-existent `--check`
  flag; the regenerated numbers were kept on purpose and are the ones the README cites.
