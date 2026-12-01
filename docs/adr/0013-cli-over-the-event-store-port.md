# ADR-0013: CLI over the EventStore port

- Status: accepted · revisable-por-miguel · confirmed (revisado por agente por delegación de Miguel 2026-12-01)
- Date: 2026-12-01
- Deciders: L18 principal engineer (agent)

## Context
SPEC §2 asks for `pnpm kata es:rebuild <projection>`, `es:replay --to <position>` and
`es:inspect <streamId>`; SPEC §9 asks that a full rebuild of the seed equal the incremental
projection and take < 5 s. Without Docker there is no long-lived database to point the CLI at.

## Decision
- The commands take an `EventStore` and fold a fresh read model from `readAll`; they never touch a
  running server's state.
- Store source: `--data <dir>` opens a persistent PGlite directory; `--seed` loads the KataJam seed
  into memory through the in-process test-mode server (port 21820 by default, `--port` to change).
- `es:rebuild` reports events read, position, the projection's checkpoint and a SHA-256 digest of
  its query view in canonical order; equal digests mean equal query results.
- Output is one JSON document; exit 0 ok, 1 the command failed, 2 usage error.

## Consequences
- The golden test compares rebuild and event-by-event fold digests for all six projections on the
  seed (4,089 events) and bounds the rebuild at < 5 s. A rebuild folds all six projections; the
  seed fold is about 14 ms (derived from the 1 M-event throughput in `evidence/volume/volume.json`,
  not measured on the seed).
- `--seed` loads the seed over HTTP on every run (time not measured); a Postgres source arrives
  with the Docker phase. Its default port 21820 is also the viewer preview port: stop
  `make viewer-serve` or pass `--port`.
- (Figures amended 2026-12-01 after the delegated review below.)

## Review (2026-12-01)

Revisado por agente por delegación de Miguel 2026-12-01: confirm (diseño); corregir las cifras derivadas.

Notes:
- Exit codes and flags match (`cli/kata.ts:77,89,92`; `cli/store.ts`). Digest and checkpoint as stated (`cli/commands.ts:85-89,114`).
- A rebuild folds all six projections, not one (`evidence/volume/volume.json`, rebuild.projection). "Canonical order" only sorts jams by slug (`cli/commands.ts:63-68`).
- The golden test asserts >1000 events, digest equality and <5 s (`cli/test/seed-golden.test.ts:19-28`), not 4089 events or 15 ms. The 15 ms is derivable from `volume.json` throughput but not measured on the seed.
- `--seed` uses port 21820, which is also the viewer preview port (SPEC §8; Makefile).

Follow-ups: fix the "one projection" wording; label the 15 ms as derived or measure it; document the port clash.
Applied 2026-12-01 in the Consequences above.
