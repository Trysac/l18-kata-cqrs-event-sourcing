# KataJam spec (r2-katajam-spec)

Shared contract of the R2 architecture-kata family: one game-jam domain (KataJam), five
architectures (L13 + layered control, L15, L18, L21, L22). This repo owns the contract, the
black-box acceptance suite, the change scenarios CS1-CS5, the deterministic seed, the load
profiles, the metrics schema and the comparison site. It ships no kata.

Tracking: follow seguimiento-v2 (Trysac/00c-mirador/standard/seguimiento-v2.md).
Keep mirador.yaml, STATE.md and odd/tasks/*.md in that exact shape; update them in the same
commit that changes the state. Anything that needs Miguel is `needs-miguel`, never a note
inside `done`. No secrets or client data in these files.

## Hard rules

- The contract (`openapi/`, `asyncapi/`, `graphql/`, `schemas/`) is the source of truth; the
  reference oracle in `reference/` follows it, never the other way round.
- Every invariant I1-I10 has at least one Hurl scenario; every Hurl scenario passes against the
  reference oracle in `make ci`.
- No Docker in this phase (protocol §3.0): container work goes to `odd/tasks/docker-phase.md`.
- Ports: only `29200-29299` on `127.0.0.1` (reference API 29200, site preview 29210).
- No real data: seed is synthetic (`@example.test`, seed 2027). No secrets in the repo; JWT keys
  are generated at start-up.
- Devlog (`devlog/`, schema `devlog.v1`) is updated in the same commit as the work it describes.
- Code, docs and commits in English; Conventional Commits; no AI attribution or co-author lines.

## Commands

`make help` · `make setup` (deps + pre-push hook) · `make ci` · `make conformance` (Hurl against
`BASE_URL`, default the reference oracle) · `make seed` · `make site` · `make report`.
