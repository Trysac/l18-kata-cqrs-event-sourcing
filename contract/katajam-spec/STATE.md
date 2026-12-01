# KataJam spec — state

Last update: 2026-11-20 (v1.0.0 released; reviews applied; publication and Docker wait on Miguel)
Phase: F6 — v1.0.0 released; Docker phase and publication wait on Miguel

## Waiting on Miguel
- Decide on the personal e-mail in the commit history, then make the repo public (since 2026-11-20; ref docs/handoff/miguel-checklist.md 0)
- Portfolio domain, Cloudflare API token and account id for the site deploy (since 2026-11-20; ref docs/handoff/miguel-checklist.md 1-4)
- Authorize Docker for the conformance image, GHCR push and ZAP (since 2026-11-20; ref odd/tasks/docker-phase.md D1-D3)
- Review the revisable ADRs 0002, 0003, 0004, 0006, 0007, 0009, 0010 (since 2026-11-20; ref docs/handoff/miguel-checklist.md 6)

## Blocked
- none

## Next step
- Katas L13, L18, L15, L21, L22 can start: they pin spec-v1.0.0 (docs/implementing-a-kata.md).
- After Docker is authorized: run odd/tasks/docker-phase.md D1-D3.

## Blocks
| Block | Content | Status | Verify |
|---|---|---|---|
| E0 | KataJam spec v1: contract, Hurl suite, CS1-CS5, seed, k6, metrics, site, reviews | done (v1.0.0, 97 tests, 12/12 faults) | `make ci` |
| DK | Docker phase (conformance image, GHCR, ZAP) | needs-miguel (authorize Docker; RAM estimated: 1.5 GB) | `make docker-phase` |
| PUB | Make the repository public and deploy the site | needs-miguel (e-mail in history; domain and Cloudflare token) | `docs/handoff/miguel-checklist.md` |
