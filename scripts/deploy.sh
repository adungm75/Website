#!/usr/bin/env sh
# Builds and (re)starts the production stack on the VPS. Run from the repository root.
# Migrations run when the API container starts (Dockerfile, target `server`).
# NOT TESTED yet: written on a machine without Docker (see README, "Triển khai lên VPS").
set -eu

COMPOSE="docker compose -f docker-compose.prod.yml"

if [ ! -f .env ]; then
  echo "Missing .env: copy .env.example and fill DOMAIN, BETTER_AUTH_SECRET and the passwords." >&2
  exit 1
fi

# Refuse the development secret in production.
if grep -q '^BETTER_AUTH_SECRET=change-me' .env; then
  echo "BETTER_AUTH_SECRET is still the example value; generate one: openssl rand -base64 32" >&2
  exit 1
fi

git pull --ff-only
$COMPOSE build
$COMPOSE up -d
$COMPOSE ps

# Wait for the API to answer through Caddy.
DOMAIN=$(grep '^DOMAIN=' .env | cut -d= -f2-)
for _ in $(seq 1 30); do
  if curl -fsS "https://$DOMAIN/api/health" >/dev/null 2>&1; then
    echo "Deployed: https://$DOMAIN"
    exit 0
  fi
  sleep 2
done
echo "The API did not answer at https://$DOMAIN/api/health; see: $COMPOSE logs server" >&2
exit 1
