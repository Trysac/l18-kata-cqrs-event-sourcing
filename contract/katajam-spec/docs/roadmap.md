# Roadmap

| When | Item | Why |
|---|---|---|
| Docker phase | Build and publish `ghcr.io/trysac/katajam-conformance:1`; run it against the oracle | same interface as R1's conformance image |
| Docker phase | ZAP baseline against the oracle | `conformance.zapHigh` |
| First comparison run | Verify and fix the cost tariff in `docs/spec/metrics.md` | `cost.usdPerMonthAt50Rps` |
| When R1 changes r1-bench.v1 | Refresh the vendored copies in `metrics/` (ADR-0010) | the Hub joins both scoreboards |
| When the factory utilities ship | Replace Redocly / Ajv checks by u149, u057, u050, u345 where they add value; add an OpenAPI diff gate between spec versions | ADR-0003 |
| When typescript-eslint supports TS 7 | Drop TypeScript 6 | ADR-0006 |
| Spec 1.1 (if katas ask) | Invitations by e-mail with a test-mode outbox | out of v1 (domain §11) |

## Portability

The contract is language- and framework-neutral (OpenAPI, AsyncAPI, JSON Schema, Hurl, k6,
NDJSON). Only the tooling of this repository (oracle, generators, site) is TypeScript on Node.js;
a kata in any stack can consume the tarball and run the suite with the Hurl binary alone.
