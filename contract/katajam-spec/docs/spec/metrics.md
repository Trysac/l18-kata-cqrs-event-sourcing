# Comparison metrics (`kata-metrics.v1`)

Schema: `metrics/kata-metrics.v1.schema.json`. Every kata publishes one `kata-metrics.json` per
release. The groups `conformance`, `runtime`, `artifact`, `code`, `web` and `factory` are the
**r1-bench.v1 / factory-run.v1 groups unchanged** (vendored in `metrics/`, ADR-0010); everything
specific to R2 is under `r2`. The thesis is "this is what each architecture costs **in this domain, with these
numbers**": figures are only valid for the KataJam domain, the seed volume and the runner used.
The median is published together with its spread.

> Warning that goes in every README: the figures are valid for this domain, this volume and this
> shared runner; the variance is published next to the median.

## Rules

1. **Measured, never typed.** A value that could not be measured is `null` and listed in
   `pending` with the reason. The reference oracle's file (`metrics/examples/`) shows the shape.
2. **Same runner, same profile.** Comparison runs use the same machine class for every kata and
   5 runs of `judging-rush`; the median is reported and `p95StdevMs` carries the spread. Local
   smoke runs (`runs: 1`, 5 VU) are for checking the harness, not for comparing.
3. **Same seed.** Every kata loads `seed/snapshot/katajam-seed-v1.ndjson` and proves it with the
   fingerprint before measuring.

## Groups and how to measure them

| Group | Metric | Tool / method |
|---|---|---|
| conformance (R1) | `hurlPassPct`, `hurlTotal`, `schemathesisFailures`, `raceInvariantsExact`, `zapHighAlerts` | `make conformance`, `make schemathesis TARGET=…`, race probe of `make load-smoke`, ZAP (Docker) |
| r2.conformance | Hurl files passed, CS passed, events checked / invalid / types, webhook signatures verified, prod-mode checked | `make conformance` (`reports/conformance-summary.json`) |
| runtime (R1) | `p50Ms`, `p95Ms`, `p99Ms`, `errorRatePct`, `coldStartMs`, `rssIdleMiB`, `rssLoadMiB` | k6 `load/k6/judging-rush.js` (200 VU, 5 min, 70 % votes, 30 % leaderboard); `docker stats` |
| r2.load | profile, runs, VUs, duration, rps, p95 spread, containers | same run |
| artifact | image size, critical/high CVEs, dependencies, licences | `docker image inspect`, Trivy, package manifests |
| code | LOC, mean cyclomatic complexity, coverage, docs and README scores | `scc` 3.x, complexity tool, Vitest + V8, docs checkers |
| web (L21, L22) | initial JS gzip, LCP, INP, CLS, build time | bundle analysis, Lighthouse mobile |
| factory | tokens, USD (API-equivalent), wall clock, attempts to green, human interventions, defects after merge | `devlog/` (`devlog.v1`) or `factory-run.v1` |
| size | LOC per layer or service, files, direct dependencies | `scc` by folder |
| structure | dependency-rule violations, cycles, hotspots | `dependency-cruiser` 16.x, complexity × churn |
| quality | line coverage, mutation score of the core | Vitest + V8, StrykerJS 9 on the domain/core folders |
| change | per CS: files and lines touched, tests broken, contexts touched, CI minutes, factory cost | diff of the `change/csN` branch, CI log, devlog |
| cost | capacity for 50 rps sustained, in USD per month | formula below |

## Cost formula (estimated, nothing paid is deployed)

From the median comparison run at measured throughput `R` rps with CPU usage `u` (vCPU, from
`docker stats`) and peak memory `M` (GB):

```
vcpu_needed = ceil4(u · 50 / R)          # ceil4 rounds up to 0.25 vCPU
gb_needed   = ceil4(M)
vcpuHoursPerMonth = vcpu_needed · 730
gbHoursPerMonth   = gb_needed · 730
usdPerMonthAt50Rps = vcpuHoursPerMonth · price_vcpu_hour + gbHoursPerMonth · price_gb_hour
```

The tariff is fixed once for the whole comparison and identified in `cost.tariff`. **Prices
must be verified on the provider's public page on the day of the first comparison run** and
written here with the source URL and date; until then `usdPerMonthAt50Rps` stays `null`.

| Tariff id | vCPU-hour | GB-hour | Source | Verified on |
|---|---|---|---|---|
| `cloud-run-us-central1` | pending | pending | Google Cloud Run public pricing page | pending (first comparison run) |

## Panel

`site/` aggregates every `kata-metrics.json` it finds in `site/data/katas/` into the comparison
panel. Katas without a release show as "awaiting first release"; no row is ever filled by hand.
