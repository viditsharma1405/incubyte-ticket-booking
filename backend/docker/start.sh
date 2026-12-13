#!/bin/sh
# Container start (ADR-029): apply migrations, make sure the administrator exists,
# then run the server. Any failing step stops the container before it serves traffic.
set -eu

# Render sets RENDER_EXTERNAL_URL (https://<service>.onrender.com); use it as the
# browser origin unless APP_ORIGIN is given explicitly.
if [ -z "${APP_ORIGIN:-}" ] && [ -n "${RENDER_EXTERNAL_URL:-}" ]; then
  export APP_ORIGIN="$RENDER_EXTERNAL_URL"
fi

npx --no-install prisma migrate deploy

# Idempotent: creates the administrator, or updates the existing one (ADR-008).
if [ -n "${ADMIN_EMAIL:-}" ] && [ -n "${ADMIN_PASSWORD:-}" ]; then
  node dist/scripts/seed-admin.js
fi

exec node dist/server.js
