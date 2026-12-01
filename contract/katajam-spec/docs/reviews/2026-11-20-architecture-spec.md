# Architecture and specification review — 2026-11-20

Independent reviewer (subagent, read-only) against the family sheet (R2-comun §3-§7, §10), the
portfolio protocol (§2, §4, §5, §9) and the wave-2 instruction. Hand-checked worked numbers
(KJ-43, CS1, CS2) were confirmed correct.

| # | Severity | Finding | Resolution |
|---|---|---|---|
| S1 | major | No normative event-emission rules (order, `time`, `seq`) | fixed: domain §9.1 table |
| S2 | major | Self-rating by former team members undefined | decided: "is or ever was a member" (domain §6); oracle tracks past members; KJ-27 pins it; fault `self-rating` kills two scenarios |
| S3 | major | Optional authentication on reads not in the contract | fixed: domain §2 + `security: [{}, bearer]` on jam reads; invalid token on a read = anonymous |
| S4 | major | List orderings and tie-breaks only in summaries | fixed: domain §9.2 and §7 (creation order / `id` tie-breaks) |
| S5-S9 | minor | Idempotency byte comparison, TTL clock, concurrency; zero-rating entries; clock moving backwards and cascades; reserved pseudonym prefix; GraphQL scope; spec pinning | all written in domain.md; `deleted-` prefix reserved and pinned by CS5-01 |
| Q1 | **blocker** | I8 immutability cannot fail in the suite | resolved by ADR-0009 (observable stability) + fault `results-on-read`, detected by KJ-45 |
| Q2 | major | Event schema validated for one file only | fixed (see code review M2) |
| Q3 | major | Prod-mode check silently skipped for real targets | fixed: `--target` requires `--prod-target` or an explicit `--skip-prod-mode`, reported in the summary |
| Q4 | major | CS3 HMAC only format-checked | fixed: the runner recomputes the signature with the published test secret |
| Q5 | major | Reads after writes without retry (eventual consistency) | fixed: every API read retries within the 2 s window |
| Q6 | minor | Mutation evidence thin (8 faults) | fixed: 12 faults covering I3, I5, I8, I9 too |
| Q7 | minor | Partial replay assertion | fixed: KJ-19 checks the replayed body fields |
| A1 | major | `kata-metrics.v1` renamed r1-bench.v1 fields | fixed: ADR-0010, R1 groups vendored and referenced unchanged |
| A2 | major | Panel does not validate ingested files | fixed: build-time validation |
| A3 | minor | Load profile reads only the cheap provisional view; unseeded randomness | `LEADERBOARD_JAM` option for the final view; seeded per-VU generator |
| A4 | minor | Node version not recorded | already in ADR-0006 (Node 26 machine, engines ≥ 24) |
| G1 | major | Protocol §9 items open (sessions/phases devlog, reviews, tags) | closed in the release commit of the same day |
| G2 | minor | Sheet §5 tools replaced | Schemathesis now runs in `make ci` (ADR-0003); u057/u149 remain on the roadmap |
| G3 | minor | Sheet §10 doc details (GIF, u080 C4 generation, upper-case file names) | GIF is out until program phase F7 (protocol §8); C4 written by hand; names kept lower-case (portfolio template convention) |
