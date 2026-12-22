# ADR-0002: Vendor the spec at contract/katajam-spec and license MIT on a private repo

- Status: accepted (revisable-por-miguel) · confirmed (revisado por agente por delegación de Miguel 2026-12-01) · amended by ADR-0025 (2026-12-22: the vendored `pnpm-lock.yaml` carries patch-level security bumps; every other vendored file stays byte-identical to the tag)
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Context
L13 vendored the spec at `vendor/katajam-spec`. Keystone v2.5.2 (`backend-enterprise`) denies
reads under `vendor/` (it is treated as third-party code), which would hide the contract from the
agent. The sheet says `license: MIT` and `visibility: public`; the wave-4 rule says repositories
stay private until Miguel decides.

## Decision
- The spec tag `spec-v1.0.0` (commit `63b4433`) is a `git archive` extracted at
  `contract/katajam-spec`, read-only, pinned in `kata.config.json`.
- `LICENSE` is MIT now, so making the repo public later needs no relicensing; visibility stays
  private and is `needs-miguel`.

## Consequences
- Paths differ from L13 (`contract/` instead of `vendor/`); the shared platform file `http.ts`
  points to the new directory.
- Publishing (and GitHub Pages for the viewer) waits on Miguel.

## Review (2026-12-01)
Verdict: **confirm**, revisado por agente por delegación de Miguel 2026-12-01. A fresh-context reviewer read only SPEC, the ADRs and the code.
