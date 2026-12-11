import { existsSync } from 'node:fs';
import { createApp } from './app.js';
import { ConfigError, parseEnv } from './config/env.js';
import { createPrismaClient } from './shared/db/prisma.js';
import { createJsonLogger } from './shared/logger.js';

const logger = createJsonLogger();
/** Longest wait for in-flight requests on shutdown before remaining connections are closed. */
const SHUTDOWN_GRACE_MS = 10_000;

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

let env;
try {
  env = parseEnv(process.env);
} catch (error) {
  if (error instanceof ConfigError) {
    logger.error('Invalid configuration', error); // names variables, never their values
    process.exit(1);
  }
  throw error;
}

const db = createPrismaClient(env.DATABASE_URL, {
  poolMax: env.DB_POOL_MAX,
  poolTimeoutMs: env.DB_POOL_TIMEOUT_MS,
  lockTimeoutMs: env.DB_LOCK_TIMEOUT_MS,
  statementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS,
});
const app = createApp({ db, config: env, logger });

const server = app.listen(env.PORT, () => {
  logger.info(`API listening on port ${env.PORT} (${env.NODE_ENV})`);
});

let stopping = false;

/** Stop accepting connections, let in-flight requests finish (bounded), then close the pool. */
function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  logger.info(`${signal} received, shutting down`);
  const force = setTimeout(() => {
    logger.warn('Shutdown grace period over; closing remaining connections');
    server.closeAllConnections();
  }, SHUTDOWN_GRACE_MS);
  force.unref();
  server.close(() => {
    clearTimeout(force);
    void db.$disconnect().finally(() => process.exit(0));
  });
  server.closeIdleConnections();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
