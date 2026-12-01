#!/bin/sh
# Local quality gate (protocol §3.4): lint, format, types, contracts, unit tests with coverage,
# conformance against the reference oracle, security. Appends one line to devlog/ci.jsonl.
set -u
START=$(date +%s)
PNPM=${PNPM:-"npx -y pnpm@10.34.9"}
FAILED=""

step() {
  name=$1; shift
  echo "==> $name"
  if ! "$@"; then FAILED=$name; finish 1; fi
}

finish() {
  node scripts/ci-log.ts ci "$1" "$START" "$FAILED" reports/junit-all.xml
  if [ "$1" = 0 ]; then echo "make ci: OK"; else echo "make ci: FAILED at step '$FAILED'" >&2; fi
  exit "$1"
}

mkdir -p reports
step format   $PNPM exec prettier --check .
step lint     $PNPM exec eslint .
step types    node node_modules/typescript7/bin/tsc -p tsconfig.json
step contracts node scripts/validate-contracts.ts
step seed-snapshot node seed/generate.ts --check
step seed-load node seed/load-via-api.ts --spawn-oracle
step site     node site/build.ts
step unit     $PNPM exec vitest run --coverage
step conformance node scripts/conformance.ts --suite all
step schemathesis node scripts/schemathesis.ts
step suite-mutation node scripts/suite-mutation.ts
step merge-reports node scripts/merge-junit.ts reports/junit-unit.xml reports/junit-conformance.xml reports/junit-conformance-prod.xml reports/junit-all.xml
step secrets  gitleaks detect --no-banner --redact --source . --config .gitleaks.toml
step audit    $PNPM audit --audit-level high
step osv      osv-scanner scan --lockfile pnpm-lock.yaml
SAST_DIRS=$(for d in reference scripts seed site load test; do [ -d "$d" ] && printf '%s ' "$d"; done)
step sast     semgrep scan --metrics=off --error --quiet --config p/typescript --config p/nodejs $SAST_DIRS
finish 0
