# Docker phase

Objective: run every task that needs containers once Miguel authorizes Docker for this project.
Branch: `main`
Delivery: one branch `chore/docker-phase` merged after the runs, evidence in `evidence/YYYY-MM-DD/`
Runner: `make docker-phase`

## Specs
- S1 Protocol §3.0: no Docker until Miguel authorizes it; every container task is listed here as `needs-miguel` with its RAM estimate.

## Tasks
| ID | Task | Specs | Route | Status | Commit |
|---|---|---|---|---|---|
| D1 | Build the conformance image `ghcr.io/trysac/katajam-conformance:1` and run it against the reference oracle | S1 | user | needs-miguel (authorize Docker; RAM estimated: 1 GB) | |
| D2 | Publish the conformance image to GHCR as ghcr.io/trysac/katajam-conformance:1 | S1 | user | needs-miguel (authorize Docker and GHCR push; RAM estimated: 1 GB) | |
| D3 | ZAP baseline scan against the reference oracle (conformance.zapHigh) | S1 | user | needs-miguel (authorize Docker; RAM estimated: 1.5 GB) | |
