# Server image for the docker-phase compose stack (D2). Node runs the TypeScript sources directly
# (type stripping), so the image holds the production dependencies and the sources, no build step.
# Base pinned by tag and digest (docs/docker-phase.md). Alpine since ADR-0025: the Debian slim base
# carried ~50 High findings with no fix; the runtime stage upgrades Alpine packages and drops npm,
# corepack and yarn, which the server never runs (npm's bundled tar was the other High findings).
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN npm install --global --ignore-scripts pnpm@10.34.9 \
 && pnpm install --prod --frozen-lockfile --ignore-scripts

FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn* \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json kata.config.json ./
COPY packages ./packages
COPY adapters ./adapters
COPY apps/server ./apps/server
COPY contract/extensions ./contract/extensions
COPY contract/katajam-spec/openapi ./contract/katajam-spec/openapi
COPY contract/katajam-spec/schemas ./contract/katajam-spec/schemas
USER node
EXPOSE 21800
HEALTHCHECK --interval=3s --timeout=3s --retries=40 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:21800/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "apps/server/main.ts"]
