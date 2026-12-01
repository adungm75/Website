# Production images (docker-compose.prod.yml).
#   target `server`: the API (Express + Socket.IO), applies migrations on start.
#   target `web`:    Caddy with the built client; HTTPS, static files, proxy to the API.
# NOT TESTED yet: written on a machine without Docker (see README, "Triển khai lên VPS").

FROM node:22-bookworm-slim AS build
# Prisma's engines need OpenSSL.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY server/package.json server/
COPY client/package.json client/
COPY e2e/package.json e2e/
COPY server/prisma.config.ts server/
COPY server/prisma server/prisma
# Playwright's browsers are only for the end-to-end tests.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS server
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
# The Prisma CLI (migrations) and the server's external packages come with node_modules.
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
# The whole workspace: dist, prisma, and its own node_modules if npm left one there.
COPY --from=build /app/server ./server
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads
USER node
EXPOSE 3000
CMD ["sh", "-c", "npm run db:deploy && exec npm run start -w @app/server"]

FROM caddy:2.10-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/client/dist /srv
