# Architecture of r2-katajam-spec (C4)

This repository is a **contract repository**: its "system" is the set of artefacts katas build
against and the tooling that proves those artefacts are consistent.

## Level 1 — context

```mermaid
flowchart LR
  builder[Kata builder<br/>human or agent] -->|reads spec, runs suite| spec[(r2-katajam-spec)]
  spec -->|tarball spec-vX.Y.Z| katas[R2 katas<br/>L13 + control, L15, L18, L21, L22]
  katas -->|kata-metrics.json| spec
  spec -->|static site + panel| pages[Cloudflare Pages<br/>katajam-spec subdomain]
  pages --> reader[Recruiters, clients, readers]
  hub[Portfolio Hub] -->|reads portfolio.yaml, metrics| spec
  factory[Agent factory] -->|factory-run.v1 costs| katas
```

## Level 2 — containers

```mermaid
flowchart TB
  subgraph contract[Contract]
    openapi[openapi/<br/>OpenAPI 3.1 + problems]
    asyncapi[asyncapi/<br/>AsyncAPI 3.0]
    gql[graphql/<br/>SDL]
    schemas[schemas/<br/>JSON Schema 2020-12]
  end
  subgraph proof[Proof]
    hurl[conformance/hurl<br/>46 scenarios]
    cs[change-scenarios<br/>CS1-CS5]
    oracle[reference/<br/>in-memory oracle]
    tests[reference/test, test/<br/>unit, property, contract]
  end
  subgraph data[Data and measurement]
    seed[seed/<br/>generator + snapshot + loader]
    load[load/k6<br/>judging-rush]
    metrics[metrics/ + impl/<br/>kata-metrics.v1, r2-impl.v1]
  end
  site[site/<br/>static generator + panel]
  gate[scripts/ci.sh<br/>make ci]
  openapi --> schemas
  asyncapi --> schemas
  oracle -->|validates bodies with| schemas
  hurl -->|black box| oracle
  cs -->|black box| oracle
  seed -->|API| oracle
  load -->|HTTP| oracle
  site -->|renders| contract
  site -->|reads| metrics
  gate --> proof
  gate --> data
```

## Level 3 — reference oracle components

```mermaid
flowchart LR
  http[server.ts<br/>node:http router, schema validation,<br/>auth, idempotency, cursors, metrics] --> domain[domain.ts<br/>KataJam rules I1-I10 + CS1-CS5]
  domain --> scoring[scoring.ts<br/>I7/I8 pure functions]
  domain --> events[events.ts<br/>CloudEvents log + CS3 webhooks]
  domain --> clock[clock.ts<br/>injectable domain clock]
  http --> auth[auth.ts<br/>ES256 demo tokens + JWKS]
  domain --> cover[cover.ts<br/>deterministic SVG covers]
  http --> problems[problems.ts<br/>RFC 9457]
```

The oracle is deliberately a single domain module (ADR-0002): it exists to prove the suite,
not to be compared. Seeded faults (ADR-0008) live in `domain.ts` and `server.ts` and are inert
unless test mode and `KATAJAM_FAULTS` are set.

## Quality attributes

| Attribute | How |
|---|---|
| Consistency of the contract | one source per concern (schemas referenced by OpenAPI and AsyncAPI); validators in `make ci` |
| Executability of the suite | every scenario green against the oracle on every push |
| Strength of the suite | suite mutation run must kill every seeded fault |
| Reproducibility | pinned tools with checksums, deterministic seed, local gate < 2 min |
| Security | no secrets (keys generated at start-up), gitleaks, audit, OSV, Semgrep, CSP on the site |
| Accessibility | axe-core WCAG 2.2 AA on every page, light and dark |
