# Runbook

Local operation of the L18 kata. Everything binds to 127.0.0.1 in the 21800-21899 block.

## Start and stop

| Task | Command | Notes |
|---|---|---|
| Install | `make setup` | pnpm install, pinned Hurl 8.1.0, pre-push hook |
| Check toolchain | `make doctor` | Node, pnpm, Hurl, gitleaks, osv-scanner, semgrep, free ports |
| Server | `make server` | test mode on 21800; `STORE=memory` for the memory store; `KATAJAM_PORT` to move it |
| Fixed clock | `KATAJAM_CLOCK_FIXED=<ISO-8601> make server` | test mode only |
| Replay viewer | `make viewer && make viewer-serve` | <http://127.0.0.1:21820/> |
| Stop | Ctrl+C | the server keeps nothing between runs (see below) |

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `KATAJAM_PORT` | 21800 | HTTP port |
| `KATAJAM_TEST_MODE` | unset (prod) | `true` enables `/__test__/*` (reset, clock, events, fingerprint, webhook deliveries) and captures webhooks instead of sending them |
| `KATAJAM_CLOCK_FIXED` | none | fixed instant for the test clock |
| `STORE` | `pglite` | `pglite` or `memory` |

`kata.config.json` lists the spec release and the applied change scenarios; `GET /api/v1/meta` reports
them.

## State and durability

- The server opens PGlite **in memory** and creates the vault master key per process
  (ADR-0017). A restart starts from an empty log and earlier wrapped keys cannot be unwrapped.
  This is the kata's local runtime; durable PostgreSQL 17 is the Docker phase.
- The read model is rebuilt from the log at boot (ADR-0015). Seed-size boot is instant; at about
  1 M events it takes 10.3 s and 2.26 GB of heap (`make volume`). The 5 s boot target applies to the
  durable store (ADR-0020).

## Inspecting the log

```sh
pnpm kata es:inspect <streamId> --seed            # or --data <dir>
pnpm kata es:replay --to <globalPosition> --seed
pnpm kata es:rebuild <projection> --seed          # prints events, ms and a digest
```

HTTP: `GET /api/v1/jams/{slug}/leaderboard?asOf=<ISO-8601>` (time travel), the stream-inspection
and projection-lag extension endpoints (ADR-0014).

## Eventual reads

Every read says `X-Consistency: eventual` and `X-Projection-Position`. A client that must read its
own write passes `?minPosition=<position returned by the write>`; the server waits for the
projection to reach it.

## Erasure

Erasing a participant deletes their key; personal fields read as `[erased]` everywhere (API,
projections, CLI, viewer). It is irreversible by design. The log itself is never edited.

## Checks

| Check | Command | Time |
|---|---|---|
| Full gate | `make ci` (`sh scripts/ci.sh`) | ≈ 2 min; logs to `devlog/ci.jsonl` |
| Conformance only | `make conformance` | uses 21800 and 21801 |
| Mutation | `make mutation` | several minutes; `reports/mutation/` |
| Volume | `make volume` | ≈ 1 min, 8 GB heap limit; `evidence/volume/volume.json` |
| Metrics | `make metrics` | after conformance, ci and mutation; `metrics/kata-metrics.json` |

## Troubleshooting

| Symptom | Cause | Action |
|---|---|---|
| `EADDRINUSE` on 21800/21801 | a previous server or suite still running | stop it, or `KATAJAM_PORT=<free port>` |
| `kata ... --seed` fails to listen on 21820 | `make viewer-serve` holds the port | stop the preview, or pass `--port` |
| `409 concurrent-modification` | expected version clash on a stream | reload and retry the command |
| Read misses a just-written change | projection behind | pass `?minPosition=` |
| `make volume` runs out of memory | heap limit | the recipe sets `--max-old-space-size=8192`; reduce `--copies` |
| `hurl` not found | setup not run | `make setup` (downloads the pinned, hash-checked release) |
