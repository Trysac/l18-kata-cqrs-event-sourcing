# ADR-0005: Hurl 8.1.0 as a pinned, checksum-verified project-local binary

- Status: accepted
- Date: 2026-11-20
- Deciders: R2-spec principal engineer (agent)

## Context and problem statement

The suite uses Hurl like R1. Hurl was not installed on the machine and installing global tools
is not allowed (protocol §3.5). The npm package `@orangeopensource/hurl` truncated the Windows
binary (devlog E001) and pulled `extract-zip` with two high advisories and no fix (E005).

## Considered options

1. npm package `@orangeopensource/hurl`.
2. Global install with winget/scoop.
3. Download the official release archive, pin version and SHA-256, unpack into `.tools/hurl/`.

## Decision

Option 3 (`scripts/lib/tools.ts`, `make setup`). On Linux containers Hurl comes from the
distribution or the official image (`conformance/Dockerfile`); `HURL_BIN` overrides everything.
Scenarios run with `--test --jobs 1` because they share a single clock and `__test__/reset`.

## Consequences

- Good: no vulnerable dependency, deterministic binary, works on Windows.
- Bad: a new pinned hash per platform when Hurl is upgraded (one line each).

## Validation

`make setup` prints the resolved binary and its version; `pnpm audit` and `osv-scanner` run
in `make ci`.
