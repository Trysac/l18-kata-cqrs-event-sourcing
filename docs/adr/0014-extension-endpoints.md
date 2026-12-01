# ADR-0014: Extension endpoints — asOf leaderboard, stream inspection, projection lag

- Status: accepted · revisable-por-miguel · confirmed (revisado por agente por delegación de Miguel 2026-12-01)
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
- An `asOf` read costs O(log size); acceptable at kata scale (seed ≈ 4 k events); not timed (amended 2026-12-01 after the review below).
- Once crypto-shredding lands (F008), streams return ciphertext envelopes for PII fields; erased
  participants read `[erased]` after a rebuild.
- Alternative rejected: a snapshot per day for `asOf` — faster, but a second source of truth.

## Review (2026-12-01)

Revisado por agente por delegación de Miguel 2026-12-01: confirm.

Notes:
- The extension contract exists and marks the operations `x-kata-extension: true` (`contract/extensions/l18-extensions.openapi.yaml:16,38,57`).
- asOf is a full-log scan with per-page filtering (`packages/application/src/usecases.ts:684-694`); the live model is untouched.
- Streams are organizer-only (`packages/application/src/authorization.ts:36`); the response omits metadata (`usecases.ts` stream, ~706-720).
- Projection lag is `max(0, head - checkpoint)` (`usecases.ts:723-734`).
- Dependency rules match (`.dependency-cruiser.cjs:19-20,66`).
- The echoed asOf is floored to whole seconds (`packages/domain/src/time.ts:7-9`).
- "Measured in T9" is not supported: `evidence/volume/volume.json` has no asOf timing.

Follow-ups: remove "measured in T9" or add an asOf timing.
Applied 2026-12-01: "measured in T9" removed.
