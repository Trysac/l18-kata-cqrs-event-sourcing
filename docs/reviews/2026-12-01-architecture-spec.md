# Architecture + spec review — l18-kata-cqrs-event-sourcing, 2026-12-01

**Independent review.** Written by a read-only subagent with fresh context; reproduced as returned (layout only). Resolution of each finding: see [2026-12-01-resolution.md](2026-12-01-resolution.md).

**Read-only breach during the review.** The reviewer ran `node scripts/kata-metrics.ts --check`; the script has no `--check` mode, so it rewrote `metrics/kata-metrics.json` at `f91871e`. The implementing session kept the regenerated numbers (coverage 94.35 %, 5,499 lines) on purpose; they are the figures the README now cites. The reviewer's own note:

> I ran `node scripts/kata-metrics.ts --check`. The script has no `--check` mode, so it rewrote the tracked file `metrics/kata-metrics.json`. The new file has commit f91871e, measuredAt 19:59:28Z, loc 5,499, coveragePct 94.35 and server LOC 158. I did not revert it, because I may not edit files. To restore the committed file, run `git checkout -- metrics/kata-metrics.json`, or keep the new numbers on purpose. My focused vitest run also rewrote `reports/junit-unit.xml`, which git ignores. While I worked, `CHANGELOG.md` and `docs/reviews/` showed up as untracked. I assume your session created them.

Independent reviewer (subagent, read-only).

## Scope

- `feat/t10-release` @ `f91871e` ("refactor(server): drop the dead KeyVault allocation before build()").
- What was checked:
  - the dependency rules against `docs/ARCHITECTURE.md`;
  - ADR-0001..0020 against the code (status lines and amendments);
  - `SPEC.md` §1-§12 and `odd/tasks/l18.md` S1-S9;
  - README/README.es claims against `metrics/kata-metrics.json` and `evidence/volume/volume.json`;
  - `katajam.impl.yaml`;
  - whether the known gaps are stated honestly.
- Already known and not reported again: ADR-0019 waits on Miguel's decision; Docker phase D1-D4 is not authorized; the viewer has no hasher port (ADR-0018); the repo stays private by owner rule.

## Method

| Command | Observed |
|---|---|
| `pnpm exec depcruise --config .dependency-cruiser.cjs packages adapters apps cli` | no dependency violations (72 modules, 207 dependencies) |
| `depcruise --output-type text` (graph extraction) | projections → domain, eventstore (type-only); application → domain, eventstore, projections; viewer/src → application, domain, eventstore; **cli → adapters/pg, apps/server, eventstore, projections** |
| `node scripts/kata-metrics.ts --check` | no `--check` flag exists; it **rewrote** `metrics/kata-metrics.json` (see the note above): coverage now 94.35 % (committed: 93.93 %), loc 5,499 (committed: 5,498); manifest valid |
| `vitest run packages/domain packages/eventstore packages/projections` | 140/140 passed |
| `git log` on the five `mergeCommit` values in `katajam.impl.yaml` | all are two-parent `merge: change/csN` commits, in order |
| rg/read: `scripts/ci.sh`, `vitest.config.ts`, `stryker.config.mjs`, `adapters/pg`, `usecases.ts`, ADR headers and Review sections | see the findings |
| L13 `metrics/kata-metrics.json` and `l13-comparison.json` | 5,862 LOC, 36 files, 93.65 %, 93.44 % match the README; the L13 LOC excludes comment-only lines |
| `git tag`; `devlog/*.jsonl` | no tag; `sessions.jsonl` and `phases.jsonl` are empty |

Not verified:
- `make ci` end to end; conformance (the 59/59 and 476-event figures were taken from the metrics file);
- `make volume` (figures read from the JSON only);
- the viewer build and the browser;
- PGlite suites, `cli/test/seed-golden.test.ts`, shredding tests (only located, not run);
- mutation run; a planted-violation probe (writing files was forbidden);
- GitHub metadata (no network).

## Requirements traceability

### odd/tasks/l18.md

| Item | Status | Evidence |
|---|---|---|
| S1 event store, concurrency, snapshots, subscription, CLI | Met; snapshots narrowed by ADR-0020 | `packages/eventstore/test/event-store.contract.test.ts:98`; `cli/` |
| S2 deciders pure, Node-free, I1-I10 | Met (purity verified) | depcruise `deciders-are-pure`, `core-is-node-free` |
| S3 six projections, checkpoints, eventual reads, minPosition | Met | `adapters/rest/rest.ts:42-43`; `usecases.ts:179` |
| S4 upcasting, shredding, idempotency by Idempotency-Key **and commandId** | Partial, deviation undocumented (A2) | `test/fixtures/ratingcast-v1.events.jsonl`; `adapters/crypto/key-vault.ts`; `usecases.ts:136-140` |
| S5 extensions | Met (not run) | ADR-0014; `adapters/rest/test/extensions.test.ts` |
| S6 viewer < 1.5 MB | Met | ADR-0018; local `dist/assets` is 694,877 B |
| S7 G/W/T tests, properties, 50 writers, golden, v1 corpus, shredding search, mutation ≥ 85 % | Met; mutation scope narrower than the README says (A4) | `stryker.config.mjs:13,24`; `cli/test/seed-golden.test.ts`; `test/shredding/` |
| S8 CS measured, manifest, metrics, volume | Met, with ADR-0019 pending | `evidence/change/`; `katajam.impl.yaml`; `evidence/volume/volume.json` |
| S9 make ci, devlog, tracking, reviews, v1.0.0, handoff | Pending (T10) | A6 |

### SPEC.md

| § | Status | Evidence |
|---|---|---|
| §1-§2 goal and scope | Met; Pages publication is needs-miguel (T11) | — |
| §3 architecture | Met; the unit list is out of date (A7) | `.dependency-cruiser.cjs` |
| §4 event store | Partial (A2); insert-only trigger present; snapshots per ADR-0020 | `adapters/pg/pg-event-store.ts:62-65` |
| §5 deciders, Bayesian score, vote-order property | Met (domain tests pass) | `packages/domain/test/` |
| §6 projections, head wait ≤ 2 s, headers | Met | `usecases.ts:179`, ADR-0012 (amended) |
| §7 upcasting, shredding, u163 audit | Met (not run) | `test/shredding/shredding.test.ts` |
| §8 PGlite, ports 21800-21899 | Met; runtime is not durable (stated in Known gaps) | README Ports |
| §9 gates | Met as configured | `vitest.config.ts:27-30`; `scripts/ci.sh:25-46` |
| §10 security | Met (not run) | ADR-0014 review; `authorization.ts:36` |
| §11 targets | Seed < 5 s: Met, but the 19 ms figure has no evidence file (A3); 1 M boot over target, documented (ADR-0020) | `volume.json` |
| §12 deliverables | Partial: no CHANGELOG or development report at HEAD, no reviews, no tag (A6) | `git ls-tree HEAD` |

## Findings

### Medium

- **A1 — The README compares L13 and L18 LOC under different definitions.**
  - L18 counts non-blank lines, comments included (`scripts/lib/kata-metrics.ts:59`).
  - L13 counts non-blank lines that are not only a comment (L13 `metrics/l13-comparison.json:6`).
  - So "5,862 vs 5,498" (`README.md:113`, README.es equivalent) overstates L13 relative to L18.
  - Recommendation: count both the same way, or state the difference next to the table.
- **A2 — SPEC §4 and S4 event metadata and idempotency differ from the code, and no ADR records it.**
  - SPEC §4 promises `correlationId`/`causationId` and "idempotency by `Idempotency-Key` → `commandId`".
  - The code writes `actor`, a random `commandId` and an optional `traceparent` (`packages/application/src/usecases.ts:136-140`).
  - Idempotency is a chassis response cache (`apps/server/main.ts:89`), not tied to `commandId`.
  - Recommendation: amend SPEC §4 and S4, or record the deviation in an ADR.
- **A3 — Some README figures have no source in the files the README names.**
  - The Measurements section says its numbers come from `kata-metrics.json` and `volume.json`.
  - "Seed rebuild 19 ms" (`README.md:85`) exists only in `devlog/journal.md:96`. The ADR-0013 review already noted that the seed rebuild is not measured.
  - "684 KB" for the viewer (`README.md:43`) matches neither 694,877 B nor 678.6 KiB.
  - The committed metrics were taken at `60d0f7b`, 8 commits behind HEAD. A fresh run gives 94.35 % and 5,499.
  - Recommendation: write the seed rebuild and viewer size into an evidence file, regenerate the metrics at the release commit, and bring the tables into line.
- **A4 — The mutation label is wider than the scope that was actually mutated.**
  - The README says "deciders and projections 92.32 %" (`README.md:83`, `README.es.md:83`).
  - `stryker.config.mjs:13` mutates only `packages/domain/src/**`.
  - Recommendation: relabel it "deciders (domain)", or add projections to the mutation scope.
- **A5 — ARCHITECTURE misdescribes the CLI's dependencies, and no rule guards them.**
  - `docs/ARCHITECTURE.md:17` says "cli/ → eventstore port + projections".
  - `cli/store.ts:5-7` imports `adapters/pg`, `apps/server/main.ts` and the contract seed loader.
  - No depcruise rule restricts `cli/` or `apps/server`.
  - Recommendation: correct the diagram (the CLI is a second composition root) and add a rule if that is the intent.
- **A6 — Release closure items are open (S9 / SPEC §12).**
  - At HEAD there is no `CHANGELOG.md`, no `docs/development-report.md`, no `docs/reviews/` and no `v1.0.0` tag.
  - `devlog/sessions.jsonl` and `phases.jsonl` are empty.
  - `STATE.md`/`mirador.yaml` still say `phase: F1`.
  - `odd/tasks/l18.md:4` still says branch `feat/eventstore`.
  - These are expected in T10, but they block the release.
  - Recommendation: close them in T10. Never invent session figures; use `token_source: "unavailable"` where data is missing.

### Low

- **A7 — The SPEC §3 unit list is out of date.**
  - It lists `adapters/{rest,pg,crypto,webhook}` and puts the "SQL (Kysely) adapter" in `packages/eventstore`.
  - The real units are `adapters/notifications`, with SQL in `adapters/pg`.
  - Recommendation: update the list.
- **A8 — The ADR-0004 status line hides its amendment.**
  - `docs/adr/0004-projections-in-the-same-database.md:3` says only "accepted", although ADR-0015 amends its storage bullet.
  - Its read-your-writes paragraph (test-mode wait on the last write) also contradicts the amended ADR-0012 (wait on the store head).
  - Recommendation: add "amended by ADR-0015, ADR-0012" to the status line.
- **A9 — ADR status lines do not consistently record the delegated review.**
  - 0002, 0008, 0015, 0017, 0018 and 0020 say "confirmed".
  - 0012 (overrule), 0013, 0014 and 0016 (confirm) record the verdict only in their Review sections (e.g. `0012:3` vs `:39`).
  - Recommendation: make the status lines uniform.
- **A10 — The `projections-only-domain` exception is wider than documented.**
  - ARCHITECTURE describes the exception as type-only imports "of the store envelope".
  - The rule exempts type-only imports of any path (`.dependency-cruiser.cjs:21`).
  - Recommendation: restrict the exception to `^packages/eventstore/src/`.

## Verdict

**The architecture holds; release not ready.**

What holds:
- The dependency rules are enforced in `make ci` and report zero violations.
- The core is Node-free and the core suites pass.
- `katajam.impl.yaml` is valid, and its CS merge commits exist in order.
- The known gaps (snapshots outside the load path, the 10.3 s / 2.26 GB boot, the non-durable runtime) are stated honestly in ARCHITECTURE, README and ADR-0020, and they match `volume.json`.

Before tagging v1.0.0:
- fix A1-A4 (README and SPEC accuracy);
- add an ADR or a SPEC amendment for A2;
- close A6.

Beyond the already-known items, nothing else needs Miguel.
