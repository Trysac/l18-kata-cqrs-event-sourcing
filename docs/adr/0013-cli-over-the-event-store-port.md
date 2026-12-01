# ADR-0013: CLI over the EventStore port

- Status: accepted, revisable-por-miguel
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
  seed (4089 events); a full rebuild of one projection takes about 15 ms.
- `--seed` costs ~6 s of HTTP loading per run; a Postgres source arrives with the Docker phase.
