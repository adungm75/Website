# Production images (docker-compose.prod.yml).
#   target `server`: the API (Express + Socket.IO), applies migrations on start.
#   target `web`:    Caddy with the built client; HTTPS, static files, proxy to the API.

FROM node:22-bookworm-slim AS base
# Prisma's engines need OpenSSL.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS manifests
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY server/package.json server/
COPY client/package.json client/
COPY e2e/package.json e2e/
COPY server/prisma.config.ts server/
COPY server/prisma/schema.prisma server/prisma/

FROM manifests AS build
# Playwright's browsers are only for the end-to-end tests.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN --mount=type=cache,target=/root/.npm npm ci --foreground-scripts --no-audit --no-fund
COPY . .
RUN npm run build

# Install only API runtime dependencies, including the CLI used by migrate deploy.
FROM manifests AS runtime-deps
RUN --mount=type=cache,target=/root/.npm npm ci --workspace @app/server --omit=dev --omit=optional --no-audit --no-fund \
  && rm -rf server/src/generated

FROM base AS server
ENV NODE_ENV=production
# Include workspace-local dependencies as well as hoisted modules.
COPY --from=runtime-deps /app/ ./
COPY --from=build /app/server/dist/server.js ./server/dist/
COPY server/prisma/migrations ./server/prisma/migrations
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads
USER node
EXPOSE 3000
CMD ["sh", "-c", "npm run db:deploy && exec npm run start -w @app/server"]

FROM caddy:2.10-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/client/dist /srv
