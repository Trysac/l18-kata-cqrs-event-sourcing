# Journal

## 2026-11-20

- Session S001 starts at 20:22 (-05:00). Read the common protocol v2, the wave-2 instruction and
  the R2 family sheet. Created `Trysac/r2-katajam-spec` (private until §9, then public, MIT) with
  12 topics.
- 20:40-21:20 Contract: domain spec (I1-I10 made exact, ADR-0007), OpenAPI 3.1 (Redocly
  recommended-strict clean), AsyncAPI 3.0 with 14 CloudEvents messages, GraphQL SDL, 13 JSON
  Schemas 2020-12, problem catalog of 28 codes (ADR-0004).
- Reference oracle in memory (ADR-0002): the 46 base scenarios and 13 change-scenario files
  pass; the hand-derived ranking of KJ-43 matched the oracle on the first run.
- Seeded faults (ADR-0008): the suite detects 8/8.
- Failures that cost time: Hurl npm installer broken on Windows and vulnerable (E001, E005),
  shell heredocs eating backslashes (E002, E007), a deadlock between execFileSync and the
  in-process oracle (E003), Hurl appending to JUnit reports (E006). Learned: write code with
  backslashes only through the editor; never block the event loop of a process that serves HTTP.
- 21:20-21:35 Seed, load and metrics: deterministic snapshot (3,655 records) with an API loader
  that also checks every expected rejection; k6 judging-rush (k6 2.3.0 pinned) smoke against the
  oracle; kata-metrics.v1 and r2-impl.v1 schemas; the oracle's metrics file is generated from
  measured reports only, 7 metrics pending with reasons.
- 21:35-21:52 Site and docs: static generator (no framework) with the hub tokens; axe found
  unlabeled task-list checkboxes and non-focusable scroll regions (fixed); Lighthouse found
  layout shift on the panel (pre-rendered the initial state, CLS 0). README EN/ES, user guide
  for kata builders, C4, runbook, deploy, roadmap, handoff checklist, devlog report.
- The devlog report generator crashed on an entry corrupted by the same heredoc problem it
  described (E010): devlog lines are now validated in make ci.
- 21:55-22:20 Reviews (code, security, architecture + spec) by three independent subagents.
  The architecture review was the most valuable: the suite was executable but not yet strong
  enough (I8 unobservable, events checked for one file, HMAC format-only) and several rules the
  tests relied on were only implicit. Everything fixed or justified (docs/reviews/); Schemathesis
  with a token found 11 undocumented statuses on its first run. Decision: the repository stays
  private until Miguel decides about the personal e-mail in the commit history.
