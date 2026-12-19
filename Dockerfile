# syntax=docker/dockerfile:1
# Use the same Debian/Node family in all stages so better-sqlite3's native ABI matches.
# A release can replace this argument with an approved node:24-bookworm-slim@sha256:... digest.
ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
# Explicit source allowlist: never copy a host database, .env.local or node_modules.
COPY next.config.ts tsconfig.json tsconfig.next.json ./
COPY src ./src
COPY public ./public
COPY drizzle ./drizzle
COPY scripts/start-local.mjs ./scripts/start-local.mjs
RUN npm run build \
    && node --input-type=module -e "import{readFileSync,writeFileSync}from'node:fs';import{stripTypeScriptTypes}from'node:module';writeFileSync('next.config.mjs',stripTypeScriptTypes(readFileSync('next.config.ts','utf8')))" \
    && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ARG VCS_REF=unknown
LABEL org.opencontainers.image.source="https://github.com/SakuraLoveSmile/StudyTime" \
      org.opencontainers.image.title="Shixi" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.description="Single-user loopback-only Shixi; Linux host networking and SSH tunnel"
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    SHIXI_DB=/app/data/shixi.db \
    XDG_CONFIG_HOME=/tmp/shixi-config \
    XDG_CACHE_HOME=/tmp/shixi-cache \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
# The package-lock's Playwright CLI installs its matching Chromium and Linux libraries.
# No floating npx download or browser from the host is used.
RUN node node_modules/playwright/cli.js install --with-deps --only-shell chromium \
    && rm -rf /var/lib/apt/lists/* /root/.npm \
    && chmod -R a+rX /ms-playwright
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/next.config.mjs ./next.config.mjs
COPY --from=build /app/scripts/start-local.mjs ./scripts/start-local.mjs
COPY deploy/docker/healthcheck.mjs deploy/docker/smoke.mjs ./deploy/docker/
COPY LICENSE ./LICENSE
RUN mkdir -p /app/data/files /app/.next/cache \
    && chown -R node:node /app/data /app/.next/cache
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD ["node", "deploy/docker/healthcheck.mjs"]
CMD ["node", "scripts/start-local.mjs"]
