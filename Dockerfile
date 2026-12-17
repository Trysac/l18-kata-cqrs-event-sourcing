# Server image for the docker-phase compose stack (D2). Node runs the TypeScript sources directly
# (type stripping), so the image holds the production dependencies and the sources, no build step.
# Base pinned by tag and digest (docs/docker-phase.md).
FROM node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818 AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN npm install --global --ignore-scripts pnpm@10.34.9 \
 && pnpm install --prod --frozen-lockfile --ignore-scripts

FROM node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818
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
