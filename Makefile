# L18 kata CQRS + event sourcing. Local-only validation: no GitHub Actions (protocol §3.4).
SHELL := /bin/sh
.DEFAULT_GOAL := help
PNPM ?= npx -y pnpm@10.34.9
export PNPM

.PHONY: help setup doctor ci lint typecheck test mutation volume metrics conformance server viewer viewer-serve report validate-manifest docker-phase e8-integration

help: ## List targets
	@grep -hE '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  %-20s %s\n", $$1, $$2}'

setup: ## Install dependencies, the pinned Hurl (vendored spec) and the pre-push hook
	$(PNPM) install --frozen-lockfile
	hurl --version 2>/dev/null | grep -qF 'hurl 8.1.0 ' || node contract/katajam-spec/scripts/install-tools.ts
	cp hooks/pre-push .git/hooks/pre-push && chmod +x .git/hooks/pre-push

doctor: ## Check the local toolchain (Node, pnpm, Hurl, gitleaks, osv-scanner, semgrep, ports)
	node scripts/doctor.ts

ci: ## Full local gate; logs to devlog/ci.jsonl
	sh scripts/ci.sh

lint: ## ESLint + Prettier check
	$(PNPM) exec eslint . && $(PNPM) exec prettier --check .

typecheck: ## TypeScript 7 type check
	node node_modules/typescript7/bin/tsc -p tsconfig.json

test: ## Unit, property and adapter contract tests with coverage
	$(PNPM) exec vitest run --coverage

mutation: ## StrykerJS on the deciders (several minutes; not part of make ci); report in reports/mutation/
	VITEST_SCOPE=core $(PNPM) exec stryker run stryker.config.mjs

volume: ## 1 M-event volume test in memory (about 1 min, 8 GB heap); writes evidence/volume/volume.json
	node --max-old-space-size=8192 scripts/volume.ts

metrics: ## metrics/kata-metrics.json from conformance, coverage, mutation and change evidence
	node scripts/kata-metrics.ts

conformance: ## KataJam acceptance suite (base + applied CS) on 127.0.0.1:21800/21801
	node scripts/conformance.ts --suite all

server: ## Server on 127.0.0.1:21800 in test mode (STORE=pglite|memory)
	KATAJAM_TEST_MODE=true node apps/server/main.ts

viewer: ## Build the replay viewer (static site) into apps/replay-viewer/dist
	$(PNPM) exec vite build --config apps/replay-viewer/vite.config.ts

viewer-serve: ## Serve the built viewer on http://127.0.0.1:21820/ (run make viewer first)
	$(PNPM) exec vite preview --config apps/replay-viewer/vite.config.ts

report: ## Regenerate docs/development-report.md from devlog/
	node scripts/devlog-report.ts

validate-manifest: ## Validate portfolio.yaml against the portfolio-hub schema
	node scripts/validate-manifest.ts

# Docker authorized by Miguel for the development laptop on 2026-12-17 (scripts/docker-phase.mjs
# AUTHORIZED; until then this target exited 1). ARGS="--load --volume" adds D3 and D4.
docker-phase: ## Docker phase D1-D4 on PostgreSQL 17 (compose stack l18-dp; tears down unless ARGS=--keep)
	node scripts/docker-phase.mjs $(ARGS)

e8-integration: ## Redpanda + Redis integration (Docker; needs the shared Docker lock and <90 % memory), tears down
	node scripts/e8-integration.mjs
