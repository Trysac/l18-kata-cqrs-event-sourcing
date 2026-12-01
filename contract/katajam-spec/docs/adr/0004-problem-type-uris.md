# ADR-0004: Problem type URIs on the reserved domain katajam.example

- Status: accepted
- Date: 2026-11-20
- Deciders: R2-spec principal engineer (agent) · `revisable-por-miguel`

## Context and problem statement

RFC 9457 `type` must be a URI and stable forever: katas hard-code it, clients match on it. The
portfolio domain (`PORTFOLIO_DOMAIN`) is not bought yet, and a project must never use a name it
does not own (protocol §5, agnosticism).

## Considered options

1. `https://<PORTFOLIO_DOMAIN>/problems/<code>` — unknown today, would change later.
2. `urn:katajam:problem:<code>` — stable, but unusual for HTTP APIs.
3. `https://katajam.example/problems/<code>` — `.example` is reserved by RFC 2606 and can never
   belong to anyone.

## Decision

Option 3, plus a machine-readable `code` member that clients should prefer. The type URI is an
identifier, not a link; the human-readable catalog is `openapi/problems.yaml` and the site page
"Problems".

## Consequences

- Good: stable from v1.0.0 regardless of the domain purchase; no third-party name.
- Bad: the URI does not resolve; documented in the README and the site.

## Validation

`schemas/problem.schema.json` pins the pattern; `reference/test/units.test.ts` checks the
oracle's catalog equals `openapi/problems.yaml`.
