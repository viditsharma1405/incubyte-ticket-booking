import { existsSync } from 'node:fs';
import { createApp } from './app.js';
import { createBackgroundWorker, createEmailSender } from './background.js';
import { createLiveStreams, createPgSeatFeed } from './modules/live/index.js';
import { ConfigError, parseEnv } from './config/env.js';
import { systemClock } from './shared/clock/clock.js';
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
const seatFeed = createPgSeatFeed({ connectionString: env.DATABASE_URL, logger });
const liveStreams = createLiveStreams({
  max: env.LIVE_MAX_STREAMS,
  maxPerUser: env.LIVE_MAX_STREAMS_PER_USER,
});
const app = createApp({ db, config: env, logger, seatFeed, liveStreams });
// Waitlist processing and email delivery, in this process (ADR-023). State lives in PostgreSQL.
const worker = createBackgroundWorker({
  db,
  config: env,
  clock: systemClock,
  logger,
  sender: createEmailSender(env, logger),
});

const server = app.listen(env.PORT, () => {
  logger.info(`API listening on port ${env.PORT} (${env.NODE_ENV})`);
  if (env.WORKER_ENABLED) {
    worker.start();
    logger.info(`Background worker started (email provider: ${env.EMAIL_PROVIDER})`);
  }
});

let stopping = false;

/**
 * Stop the worker and stop accepting connections, let in-flight requests and the current worker
 * step finish (both bounded), then close the pool.
 */
function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  logger.info(`${signal} received, shutting down`);
  const force = setTimeout(() => {
    logger.warn('Shutdown grace period over; closing remaining connections');
    server.closeAllConnections();
  }, SHUTDOWN_GRACE_MS);
  force.unref();
  const workerStopped = worker.stop(); // bounded by WORKER_STOP_TIMEOUT_MS, never rejects
  server.close(() => {
    clearTimeout(force);
    void workerStopped
      .then(() => Promise.allSettled([seatFeed.close(), db.$disconnect()]))
      .finally(() => process.exit(0));
  });
  // Live streams never go idle on their own: end them so the server can close (ADR-022).
  liveStreams.closeAll();
  server.closeIdleConnections();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
