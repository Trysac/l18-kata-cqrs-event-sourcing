#!/bin/sh
# Local quality gate (protocol §3.4): format, lint, types, dependency rules, unit/property/contract
# tests with coverage, the replay viewer build, the KataJam acceptance suite, security.
# Steps whose inputs do not exist yet (viewer, server) are skipped and say so.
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

dirs() { for d in "$@"; do [ -d "$d" ] && printf '%s ' "$d"; done; }

mkdir -p reports
step format   $PNPM exec prettier --check .
step lint     $PNPM exec eslint .
step types    node node_modules/typescript7/bin/tsc -p tsconfig.json
if [ -f apps/replay-viewer/tsconfig.json ]; then step types-viewer node node_modules/typescript7/bin/tsc -p apps/replay-viewer/tsconfig.json; fi
step deps     $PNPM exec depcruise $(dirs packages adapters apps cli) --config .dependency-cruiser.cjs
step unit     $PNPM exec vitest run --coverage --passWithNoTests
if [ -f scripts/readme-tables.ts ]; then step readme-tables node scripts/readme-tables.ts --check; fi
if [ -f apps/replay-viewer/vite.config.ts ]; then
  step viewer-build make --no-print-directory viewer
else
  echo "==> viewer-build skipped (no viewer yet)"
fi
if [ -f apps/server/main.ts ]; then
  step conformance node scripts/conformance.ts --suite all
else
  echo "==> conformance skipped (no server yet)"
fi
step merge-reports node scripts/merge-reports.ts
step secrets  gitleaks detect --no-banner --redact --source . --config .gitleaks.toml
step audit    $PNPM audit --audit-level high
step osv      osv-scanner scan --lockfile pnpm-lock.yaml
step sast     semgrep scan --metrics=off --error --quiet --config p/typescript --config p/nodejs $(dirs packages adapters apps cli scripts)
finish 0
