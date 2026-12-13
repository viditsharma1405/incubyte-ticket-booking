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

# ADR-030: the demo admin behind the one-click button. Its password is random at every
# start and never shown, so the account can only be used through that button.
if [ "${DEMO_ADMIN_LOGIN:-false}" = "true" ] && [ -n "${DEMO_ADMIN_EMAIL:-}" ]; then
  ADMIN_EMAIL="$DEMO_ADMIN_EMAIL" \
    ADMIN_NAME="Demo Admin" \
    ADMIN_PASSWORD="$(node -e "process.stdout.write(require('node:crypto').randomBytes(24).toString('base64url'))")" \
    node dist/scripts/seed-admin.js
fi

exec node dist/server.js
