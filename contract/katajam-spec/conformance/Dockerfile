# KataJam conformance image (same interface as R1's aforo-conformance):
#   docker run --rm ghcr.io/trysac/katajam-conformance:1 --suite base
#     --target http://host.docker.internal:8080 --prod-target http://host.docker.internal:8081
#   (8081: the same kata started WITHOUT KATAJAM_TEST_MODE; without it pass --skip-prod-mode,
#   which is then reported as "prodModeChecked": false)
# Runs the 46 base scenarios (and/or CS1-CS5) with Hurl one file at a time and validates the
# CloudEvents of each file against schemas/events.schema.json. The kata must run with
# KATAJAM_TEST_MODE=true. Build context: the repository root.
#   docker build -f conformance/Dockerfile -t ghcr.io/trysac/katajam-conformance:1 .
# NOT built yet: Docker is not authorized on the development PC (odd/tasks/docker-phase.md D1).

FROM node:24-alpine3.22

# Hurl from the Alpine community repository; HURL_BIN tells the runner to use it.
RUN apk add --no-cache hurl \
 && hurl --version \
 && addgroup -S katajam && adduser -S katajam -G katajam

WORKDIR /suite
COPY package.json pnpm-lock.yaml ./
RUN npx -y pnpm@10.34.9 install --frozen-lockfile --ignore-scripts \
 && rm -rf /root/.npm /root/.cache

COPY schemas ./schemas
COPY metrics ./metrics
COPY impl ./impl
COPY openapi ./openapi
COPY conformance ./conformance
COPY change-scenarios ./change-scenarios
COPY scripts ./scripts
COPY seed ./seed
COPY reference ./reference

ENV HURL_BIN=/usr/bin/hurl \
    NODE_ENV=production
USER katajam
ENTRYPOINT ["node", "scripts/conformance.ts"]
CMD ["--suite", "base", "--target", "http://host.docker.internal:8080", "--prod-target", "http://host.docker.internal:8081"]
