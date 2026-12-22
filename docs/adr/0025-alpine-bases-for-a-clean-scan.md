# ADR-0025: Alpine bases, patched at build, for a scan with no findings; patch bumps in the vendored spec lockfile

- Status: accepted (decision delegated by Miguel, 2026-12-22) · amends ADR-0002 (the vendored spec
  stays byte-identical except its `pnpm-lock.yaml`, which carries patch-level security bumps)
- Date: 2026-12-22
- Deciders: Miguel delegated the decision ("todas las vulnerabilidades tienen que arreglarse"; the
  rest left to technical grounds). Measured by the L18 principal engineer (agent), wave 3.

## Context
The wave-3 sweep (`docs/security-notes.md`, `evidence/wave3/vuln-counts.txt`) found:
- Server image on `node:26.15.0-trixie-slim`: 0 Critical and 78 High. 51 of the Highs had no
  Debian fix (util-linux family, libsqlite3, …). 22 were npm's bundled `tar`, which the server never
  runs.
- `postgres:17.12-trixie`: 2 Critical and 104 High. 30 of them, one Critical included, were the Go
  runtime inside `gosu`; most of the Debian ones had no fix.
- Vendored spec lockfile: `cross-spawn` 7.0.6 (1 Critical, 2 High) and `minimatch` 11.0.9 (1 Low).

The wave-3 rule says to fix whatever has a fix. Highs and Criticals with no upstream fix go away
only by moving to a smaller official base, and only if conformance and the bench still pass. Both
Debian candidates kept most of them: `node:26.15.1-trixie-slim` had 73 High and the newest
`postgres:17.12-trixie` had 2 Critical and 102 High. The official Alpine variants of the same
versions had 26 High (server) and 1 Critical + 32 High (postgres), and every one of those had a
fix or sat in a binary the stack does not need.

## Decision
1. Both stages of the server image use `node:26.15.1-alpine@sha256:5f34ae84…`. The runtime stage
   runs `apk upgrade` and deletes npm, corepack and yarn; the server is started with `node` and
   never calls them.
2. PostgreSQL is built from `deploy/postgres/Dockerfile` on `postgres:17.12-alpine@sha256:84962f84…`:
   - it runs `apk upgrade` and deletes `gosu`;
   - it runs as `USER postgres`, so the entrypoint never needs gosu to drop root;
   - it has a HEALTHCHECK, which compose replaces with its own (E121).
3. The vendored spec lockfile gets `pnpm update --lockfile-only` for `cross-spawn` (7.1.2) and
   `minimatch` (11.0.21), which brings small patch bumps of four other packages with them.
   Nothing else in `contract/katajam-spec/` changes. The root project does not install from that
   lockfile; it is the spec's own conformance image. ADR-0002 gets an "amended by" line.

## Measurements (all 200 VU judging-rush on the compose stack, each session under the conformance lock)

| | before (Debian) | after (Alpine) |
|---|---|---|
| Trivy, server image | 0 C / 78 H / 93 M / 73 L / 19 unknown | **0 findings** (vuln, misconfig, secret) |
| Trivy, postgres image | 2 C / 104 H / 200 M / 156 L / 23 unknown | **0 findings** |
| Trivy fs, tracked files | 1 C / 2 H / 1 L vulns, 1 misconfig, 1 secret | 0 vulns; the two residue items in security-notes |
| image size | server 434 MB, postgres 706 MB | server 321 MB, postgres 444 MB |
| idle memory (server-test / server / postgres) | 69 / 79 / 65 MiB | 60 / 70 / 48 MiB |
| peak memory under 60 s load (server-test / postgres) | 210-249 / 105-144 MiB | 184-224 / 77-140 MiB |
| acceptance on the stack | 59/59 + prod-mode | 59/59 + prod-mode, 476 CloudEvents valid, 14/14 types, 1 webhook signature |
| D1 contract + PostgreSQL suites | 38/38 (wave 2) | 39/39 (adds the C2 race test) |
| `docker stop` of the server | 0.53 s, exit 0 | 1.21 s, exit 0 (stopped right after the 5 min run) |

Throughput and vote latency, 60 s runs (`evidence/wave3/base-ab/`):

| run (time) | server / postgres | req/s | vote p95 / p99 ms |
|---|---|---|---|
| before (02:47, busy machine) | Debian / Debian | 1 500.9 | 249.1 / 416.4 |
| after (02:50, busy machine) | Alpine / Alpine | 985.4 | 411.1 / 616.4 |
| after2 (04:55, quiet machine) | Alpine / Alpine | 1 381.5 | 250.3 / 360.5 |
| before2 | Debian / Debian | 2 212.7 | 128.8 / 154.2 |
| after3 | Alpine / Alpine | 2 024.6 | 139.9 / 162.4 |
| before3 | Debian / Debian | 1 746.6 | 208.8 / 246.2 |
| mixed | Alpine / Debian | 2 110.6 | 131.8 / 156.8 |
| mixed | Debian / Alpine | 1 467.6 | 264.6 / 348.5 |

D3 on the Alpine stack (5 min, 02:53, busy machine) ran at 1 005 req/s with 0 % errors. Vote
p50/p95/p99 was 144 / 486 / 1 399 ms, and the leaderboard_live lag p95 was 2.26 s over 94 samples.
The wave-2 figure on Debian was 1 336.9 req/s and 302 ms, measured in a different session.

The same configuration varies by up to 1.5x between runs, because other agents' stacks share the
laptop. The runs with the Alpine postgres image averaged 1 464 req/s, against 1 892 for those with
the Debian image (4 runs each). The Alpine server with the Debian postgres matched the best Debian
run. So whatever cost there is sits in PostgreSQL on musl rather than in Node on musl. Eight
60 s runs on a shared machine cannot tell a ~20 % effect from noise.

## Consequences
- 0 Critical and 0 High in every image and in the tracked files. Both images are smaller and idle
  lower.
- Conformance passes and the bench runs without errors, so the base change is allowed.
- Possible cost: PostgreSQL on Alpine may be ~20 % slower on this workload. This is suggestive but
  not proven. The vote target was already out of reach in the container over 5 min (D3
  amendment), so it does not turn a met target into a missed one.
- Revisit trigger: a quiet-machine A/B of the postgres image alone (Debian vs Alpine, ≥ 3 runs each)
  that shows a consistent gap of more than 10 %. Then weigh a patched Debian postgres image
  without gosu against the Highs it brings back, which have no fix.
- Images stay pinned by digest (docs/docker-phase.md). `apk upgrade` at build means a rebuild can
  pull newer Alpine packages than the ones scanned here, so rescan after every rebuild.
