# Changelog

All notable changes to the KataJam spec. Versions follow semver: a **major** breaks a kata that
passed the previous suite, a **minor** adds scenarios or optional fields, a **patch** fixes text
or tooling. Tags: `vX.Y.Z` (repository) and `spec-vX.Y.Z` (what katas pin).

## [1.0.0] — 2026-11-20

### Added
- Domain specification of KataJam with invariants I1-I10 made exact (ADR-0007) and a worked
  ranking example.
- OpenAPI 3.1 contract (32 operations, RFC 9457 problem catalog of 28 codes), AsyncAPI 3.0 over
  CloudEvents 1.0 (14 events), GraphQL SDL, 14 JSON Schemas 2020-12 (plus kata-metrics.v1 and r2-impl.v1).
- Acceptance suite: 46 black-box Hurl scenarios plus a production-mode check.
- Change scenarios CS1-CS5 with issues, acceptance criteria, worked numbers and 13 Hurl files.
- Reference oracle (in memory) that passes the whole suite, with 12 seeded faults; the suite
  detects all of them. Events validated after every scenario; Schemathesis and a race probe.
- Deterministic seed (seed 2027, 3,655 records) with an API loader and fingerprint.
- k6 profile `judging-rush`; metrics schema `kata-metrics.v1`; manifest schema `r2-impl.v1`.
- Static site with the navigable spec and the comparison panel (Cloudflare Pages ready).
- Local quality gate `make ci` (< 2 min, no Docker) with pre-push hook and devlog.
