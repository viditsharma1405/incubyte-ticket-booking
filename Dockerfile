# Production image (ADR-029): one container serves the API and the built frontend.
# Build:  docker build -t event-tickets .
# Secrets are never baked in; the platform supplies them as environment variables.

# ---- Build: frontend bundle and compiled backend ----
FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY frontend/package.json frontend/package-lock.json frontend/
RUN npm ci --prefix frontend
COPY frontend/ frontend/
ARG VITE_CURRENCY=INR
ENV VITE_CURRENCY=$VITE_CURRENCY
RUN npm run build --prefix frontend

COPY backend/package.json backend/package-lock.json backend/
COPY backend/prisma/ backend/prisma/
# tsconfig first: prisma generate (postinstall) reads it to choose .js import extensions.
COPY backend/prisma.config.ts backend/tsconfig.json backend/tsconfig.build.json backend/
RUN npm ci --prefix backend
COPY backend/ backend/
RUN npm run build --prefix backend

# ---- Runtime: production dependencies, the Prisma CLI for migrations, the builds ----
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    FRONTEND_DIST_DIR=/app/frontend/dist
WORKDIR /app/backend

# Prisma's migration engine needs OpenSSL.
RUN apt-get update -y \
 && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/*

COPY backend/package.json backend/package-lock.json ./
# --ignore-scripts: the generated Prisma client is already compiled into dist/.
RUN npm ci --omit=dev --ignore-scripts \
 && PRISMA_VERSION="$(node -p "require('./package-lock.json').packages['node_modules/prisma'].version")" \
 && npm install --no-save --ignore-scripts "prisma@${PRISMA_VERSION}" \
 && npm cache clean --force

COPY backend/prisma/ prisma/
COPY backend/prisma.config.ts ./
# Download the migration engine now: at run time the app user cannot write here.
RUN npx --no-install prisma version

COPY backend/docker/start.sh ./start.sh
COPY --from=build /app/backend/dist/ dist/
COPY --from=build /app/frontend/dist/ /app/frontend/dist/

USER node
EXPOSE 3000
CMD ["sh", "./start.sh"]
