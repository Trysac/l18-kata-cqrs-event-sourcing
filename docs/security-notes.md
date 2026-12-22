# Security notes: vulnerability sweep (wave 3, 2026-12-22)

Scanners: `pnpm audit` (production and dev), osv-scanner on `pnpm-lock.yaml`, Trivy 0.77.0
(`aquasec/trivy@sha256:6c905f47…`; `fs` on the tracked files with vuln, secret and misconfig,
dev dependencies included; `image` on every image the stack builds, all severities). Per-image
counts are in `evidence/wave3/vuln-counts.txt`.

## Counts

| target | before | after |
|---|---|---|
| `pnpm audit` (prod, all) | 0 / 0 | 0 / 0 |
| osv-scanner, root lockfile | 0 | 0 |
| Trivy fs, vulnerabilities | 1 Critical, 2 High, 1 Low (vendored spec lockfile: cross-spawn 7.0.6, minimatch 11.0.9) | 0 |
| Trivy fs, misconfig | 1 Low (DS-0026) | 1 Low (DS-0026, residue below) |
| Trivy fs, secrets | 1 Medium (jwt-token) | 1 Medium (residue below) |
| server image | `node:26.15.0-trixie-slim` base: 0 C, 78 H, 93 M, 73 L, 19 unknown | `node:26.15.1-alpine` patched: **0** |
| postgres image | `postgres:17.12-trixie`: 2 C, 104 H, 200 M, 156 L, 23 unknown | `postgres:17.12-alpine` patched, no gosu: **0** |

How the findings were fixed:
- The vendored spec lockfile got patch-level bumps (`cross-spawn` 7.1.2, `minimatch` 11.0.21). This
  amends ADR-0002 through ADR-0025.
- Both images moved to the official Alpine variant of the same version and run `apk upgrade` at
  build.
- The server image drops npm, corepack and yarn. The runtime never uses them, and npm's bundled
  `tar` and `promzard` carried 23 of the 26 Highs left on Alpine.
- The postgres image drops `gosu`. Its Go runtime carried the only Critical and 30 Highs left on
  Alpine. The image runs as `postgres` from the start, so the entrypoint never needs to drop root.

Details and measurements: [ADR-0025](adr/0025-alpine-bases-for-a-clean-scan.md).

## Accepted residue (no upstream fix; not removed by a base change)

| ID | severity | where | why it stays |
|---|---|---|---|
| DS-0026 (no HEALTHCHECK) | Low | `contract/katajam-spec/conformance/Dockerfile` | The vendored spec's one-shot conformance runner. It runs to completion and exits, so a health check has nothing to report, and ADR-0002 keeps vendored files as tagged. The repo's own Dockerfiles have a HEALTHCHECK. |
| jwt-token (secret rule) | Medium | `contract/katajam-spec/conformance/hurl/07-auth-invalid-token.hurl`, line 33 | A deliberately invalid token: an HS256 header, the claims `{"iss":"katajam","sub":"x","role":"organizer"}` and the signature `"signature"`. The scenario asserts that the API rejects it with 401. It signs nothing and grants nothing, and it is vendored (ADR-0002). |

Accepted (decision delegated by Miguel, 2026-12-22). These are the only findings left; neither one
can be fixed by a dependency, a base image or a configuration change in this repo.

One more finding was fixed in this run rather than accepted. The first rescan flagged demo bearer
tokens in a raw k6 `--summary-export` (`setup_data`) that had been committed locally as evidence.
The commit was amended before it was pushed, and the file now keeps only the metrics.
