# Journal

## 2026-12-01

- Session S001 (L18) starts at 11:30 (-05:00), opened by the portfolio manager conversation for
  wave 4. Read the L18 sheet, R2-comun, protocol v2, the wave-2 and wave-4/5 instructions and
  seguimiento-v2.
- F0: created `Trysac/l18-kata-cqrs-event-sourcing` (private), adopted keystone v2.5.2
  (`backend-enterprise`). The keystone deny list covers `vendor/`, so the spec is vendored at
  `contract/katajam-spec` (ADR-0002).
- F1 scaffold: tooling reused from L13 (shared platform, scripts, gates), own `SPEC.md`,
  dependency rules for pure deciders, ADRs 0001-0008.
- T4 prep: Hurl is not installed and its download waits on Miguel (T13). `scripts/lib/hurl-lite.ts`
  runs the suite's Hurl subset in process; on the oracle it passes 59/59 plus prod-mode and fails
  for each of the 12 seeded faults (ADR-0011).
