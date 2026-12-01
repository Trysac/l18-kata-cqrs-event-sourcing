# Troubleshooting run-and-verify

| Check | Symptom | Likely cause | Fix |
|---|---|---|---|
| `platform-network` | network not found | shared platform stopped | `make platform-up`; on a cold machine it takes about 2 minutes |
| `compose` | a service is `starting` or `unhealthy` | image build failed or the app crashed | `docker compose -f deploy/docker-compose.yml logs <service>`; fix and `make up` |
| `compose` | `no such file` | project has no `deploy/docker-compose.yml` | pass `--compose <file>` or `--no-compose` |
| `health:<url>` | connection refused | wrong port or the app binds to the container's loopback | the app must listen on `0.0.0.0` inside the container; the published port binds to `${BIND:-127.0.0.1}` |
| `trace` | 0 traces | wrong exporter endpoint or missing resource attribute | inside compose `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318`; `OTEL_RESOURCE_ATTRIBUTES` must contain `project.id=<slug>`; the demo must actually call the instrumented code |
| `trace` | Tempo unreachable | platform observability down | `make -C ../portfolio-platform up` and `make -C ../portfolio-platform smoke` |
| `spend` | HTTP 401 | wrong or rotated virtual key | the human recreates it with `llm-gateway/keys/create_project_keys.sh <slug>` and updates `.env` |
| `spend` | HTTP 422 `budget_exceeded` on the demo | monthly `max_budget` reached | expected hard stop; do not raise the cap, report it |
| `spend` | delta 0 | demo answered from cache or did not call the gateway | acceptable for cached demos; the report says so |
| `spend` | `LLM_GATEWAY_KEY not set` | `.env` not loaded in the shell | run the script through `make`-style env loading: `set -a; . ./.env; set +a` is the human's step, never print the file |

Telemetry endpoints (platform defaults, loopback): Tempo `http://127.0.0.1:3200`, gateway
`http://127.0.0.1:4000`, Grafana `http://127.0.0.1:3001` (dashboard "GenAI Overview",
filter `project.id`).
