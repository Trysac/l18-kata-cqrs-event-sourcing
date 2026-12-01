# ADR-0018: Replay viewer runs the real use cases in the browser

- Status: accepted · revisable-por-miguel (default hasher moved to the composition root) · confirmed (revisado por agente por delegación de Miguel 2026-12-01)
- Date: 2026-12-01
- Feature: F009 (SPEC §2, ADR-0003, ADR-0007)

## Context
SPEC §2 asks for a static replay viewer under 1.5 MB: the seed NDJSON plus the same deciders, with
a time slider over the leaderboard. The seed holds commands, not events, so something has to
decide them. The application layer imported `node:crypto` (command ids, participant pseudonym
hash), which a browser bundle cannot carry.

## Decision
- `apps/replay-viewer/src/replay.ts` replays the seed through `createUseCases` over a
  `MemoryEventStore`: the clock is set from each record's `at`, ids are counters per prefix,
  `cover` is null. The mapping is the one `seed/load-via-api.ts` uses over HTTP. Records marked
  rejected must fail; their domain codes are kept in seed order. Same deciders, write index,
  projections and fingerprint as the server.
- The slider reads `leaderboardAsOf` (ADR-0007) every 6 h from the first record to `finalClock`.
  `main.ts` only renders; the seed ships with `?raw`.
- Application is Node-free: `commandId` uses `globalThis.crypto.randomUUID()` (Web Crypto, Node
  and browsers); the SHA-256 hasher is wired by `apps/server/main.ts`. Unwired, the default hasher
  throws, so a missing port fails loudly instead of hashing differently.
- Dependency rules: `core-is-node-free` (domain, eventstore, projections, application import no
  Node core module) and `viewer-runs-the-core-only` (viewer src imports only those packages and
  the seed snapshot).
- Build: vite, `base: "./"` (any sub-path), one chunk, a plugin that fails above 1,500,000 bytes,
  preview on 127.0.0.1:21820. `make ci` typechecks the viewer with DOM libs (`types-viewer`).

## Consequences
- The first build is about 695 KB in one chunk, the seed being most of it. In the browser the
  replay, 4,089 events and 49 rejections, renders the final board on load.
- Every `createUseCases` caller that deletes participants must pass `hasher`; today only the
  server does.
- Alternative rejected: ship a precomputed event log and fold only projections. Smaller work in
  the browser, but the deciders would not run, which is the point of the viewer.
- Alternative rejected: a browser polyfill for `node:crypto`. More bytes and a hidden Node seam.

## Review (2026-12-01)
Verdict: **confirm**, revisado por agente por delegación de Miguel 2026-12-01. A fresh-context reviewer read only SPEC, the ADRs and the code.
Notes:
- The viewer builds the use cases without a hasher; safe only while the seed has no participant deletion (already a recorded consequence).
