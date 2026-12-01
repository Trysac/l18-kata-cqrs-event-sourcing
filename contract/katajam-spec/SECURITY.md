# Security policy

## Scope

This repository contains a specification, test tooling and a static site. The reference oracle
is a local test fixture bound to `127.0.0.1`; it is not deployed. There are no secrets in the
repository: demo JWT keys are generated in memory at start-up, and the seed is synthetic
(`@example.test`).

## Reporting

Please report vulnerabilities privately through GitHub's "Report a vulnerability" (Security
advisories) on this repository. Do not open a public issue for a vulnerability.

## Controls in `make ci`

gitleaks (secrets), `pnpm audit` and OSV-Scanner (dependencies), Semgrep (`p/typescript`,
`p/nodejs`), strict JSON Schema validation of every request in the oracle, signed opaque
cursors, request size limits, and a strict Content Security Policy on the site. Third-party
binaries (Hurl, k6) are downloaded from their official releases with pinned SHA-256 checksums.

## Notes for katas

The demo-token endpoint issues tokens for any role by design (it is a test harness). It also
re-issues a token for any **existing** handle with the same role, so it gives no identity
guarantee at all, and it is enabled whether or not `KATAJAM_TEST_MODE` is set. A kata that is
exposed publicly must disable it or put it behind its own identity provider.
