# KataJam spec (r2-katajam-spec). Local-only validation: no GitHub Actions (protocol §3.4).
SHELL := /bin/sh
.DEFAULT_GOAL := help
PNPM ?= npx -y pnpm@10.34.9
BASE_URL ?= http://127.0.0.1:29200
export PNPM

.PHONY: schemathesis metrics validate-manifest help setup ci format lint typecheck validate test conformance conformance-target oracle seed seed-check site site-serve report load-smoke doctor docker-phase deploy

help: ## List targets
	@grep -hE '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  %-20s %s\n", $$1, $$2}'

setup: ## Install dependencies (project-local) and the pre-push hook
	$(PNPM) install --frozen-lockfile
	node scripts/install-tools.ts
	cp hooks/pre-push .git/hooks/pre-push && chmod +x .git/hooks/pre-push
	@echo "pre-push hook installed (runs make ci)"

ci: ## Full local gate (< 10 min); logs to devlog/ci.jsonl
	sh scripts/ci.sh

format: ## Rewrite files with Prettier
	$(PNPM) exec prettier --write .

lint: ## ESLint + Prettier check
	$(PNPM) exec eslint . && $(PNPM) exec prettier --check .

typecheck: ## TypeScript 7 type check
	node node_modules/typescript7/bin/tsc -p tsconfig.json

validate: ## Validate OpenAPI, AsyncAPI, GraphQL SDL, JSON Schemas, examples and the seed snapshot
	node scripts/validate-contracts.ts

test: ## Unit and contract tests of the reference oracle and tooling (coverage)
	$(PNPM) exec vitest run --coverage

oracle: ## Run the reference oracle on 127.0.0.1:29200 in test mode (Ctrl+C to stop)
	KATAJAM_TEST_MODE=true node reference/src/main.ts

conformance: ## Base suite + CS1-CS5 against a freshly started reference oracle
	node scripts/conformance.ts --suite all

conformance-target: ## Base suite against BASE_URL (test mode) and PROD_URL (same kata without test mode)
	node scripts/conformance.ts --suite base --target $(BASE_URL) $(if $(PROD_URL),--prod-target $(PROD_URL),--skip-prod-mode)

schemathesis: ## Property-based contract tests (Schemathesis via uvx) against the oracle or TARGET
	node scripts/schemathesis.ts $(if $(TARGET),--target $(TARGET))

metrics: ## Regenerate the oracle's kata-metrics.v1 from the measured reports
	node scripts/oracle-metrics.ts

seed: ## Regenerate the deterministic seed snapshot (seed 2027)
	node seed/generate.ts

seed-check: ## Load the snapshot into a fresh oracle through the API and verify the fingerprint
	node seed/load-via-api.ts --spawn-oracle

site: ## Build the static spec site and comparison panel into site/dist
	node site/build.ts

site-serve: ## Serve site/dist on 127.0.0.1:29210
	node site/serve.ts

report: ## Regenerate docs/development-report.md from devlog/
	node scripts/devlog-report.ts

load-smoke: ## k6 smoke run of judging-rush against the oracle (needs k6; see docs/runbook.md)
	node scripts/load-smoke.ts

validate-manifest: ## Validate portfolio.yaml against the portfolio-hub schema (HUB_DIR, default ../portfolio-hub)
	node scripts/validate-manifest.ts

doctor: ## Explain what is missing (tools, keys, deploy settings) without failing silently
	node scripts/doctor.ts

docker-phase: ## Container tasks (needs Docker authorized by Miguel)
	@echo "Docker phase is not authorized yet: see odd/tasks/docker-phase.md"; exit 1

deploy: ## Deploy site/dist to Cloudflare Pages (needs CLOUDFLARE_API_TOKEN, PORTFOLIO_DOMAIN)
	node scripts/deploy.ts
