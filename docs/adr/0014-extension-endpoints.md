# ADR-0014: Extension endpoints — asOf leaderboard, stream inspection, projection lag

- Status: accepted · revisable-por-miguel
- Date: 2026-12-01
- Feature: F005 (SPEC §2)

## Context
SPEC §2 adds three operations outside the common KataJam contract, each marked
`x-kata-extension: true`. ADR-0007 already chose a bounded in-memory replay for `asOf`. Open points
were where the contract lives, who may read raw streams and what "lag" means.

## Decision
- The contract lives apart from the vendored spec: `contract/extensions/l18-extensions.openapi.yaml`
  (OpenAPI 3.1). The vendored `contract/katajam-spec` stays untouched.
- `GET /api/v1/jams/{slug}/leaderboard?asOf=<instant>`: folds a fresh read model over every event
  with `recordedAt <= asOf`, scanning the whole log (the test clock can move backwards, so the scan
  never stops at the first later event). The live read model is not touched. A jam unknown at `asOf`
  is 404; a non-ISO-8601 instant is 400 `validation-failed` at `/asOf`. The body echoes `asOf`.
- `GET /api/v1/streams/{streamId}`: organizers only (new action `stream.read`), because events carry
  participant data. 401 without a token, 403 for other roles, 404 for an empty stream. Metadata
  (actor, command id, traceparent) is not exposed.
- `GET /api/v1/projections`: `head` = store head position, `lag = head - checkpoint` per projection.
  Public, like the other reads; it exposes positions only.

- Dependency rules (`.dependency-cruiser.cjs`), found when `make ci` first ran its `deps` step:
  `projections-only-domain` ignores type-only imports (the projections name the event-store envelope
  type, erased before the browser bundle), and `core-does-not-know-the-apps` skips `/test/` files so
  an adapter's contract test may boot the composition root. Production code keeps both rules.

## Consequences
- An `asOf` read costs O(log size); acceptable at kata scale (seed ≈ 4 k events), measured in T9.
- Once crypto-shredding lands (F008), streams return ciphertext envelopes for PII fields; erased
  participants read `[erased]` after a rebuild.
- Alternative rejected: a snapshot per day for `asOf` — faster, but a second source of truth.
