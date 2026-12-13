import { existsSync } from 'node:fs';
import { createApp } from './app.js';
import { createBackgroundWorker, createEmailSender } from './background.js';
import { createShutdown } from './shutdown.js';
import { createLiveStreams, createPgSeatFeed } from './modules/live/index.js';
import { ConfigError, configWarnings, parseEnv } from './config/env.js';
import { systemClock } from './shared/clock/clock.js';
import { createPrismaClient } from './shared/db/prisma.js';
import { createJsonLogger } from './shared/logger.js';

const logger = createJsonLogger();
/** The whole graceful shutdown, signal to exit (see shutdown.ts for how it is split). */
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

for (const warning of configWarnings(env)) {
  logger.warn(warning);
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

const shutdown = createShutdown({
  server,
  liveStreams,
  worker,
  closeResources: () => Promise.allSettled([seatFeed.close(), db.$disconnect()]),
  logger,
  exit: (code) => process.exit(code),
  graceMs: SHUTDOWN_GRACE_MS,
  workerStopMs: env.WORKER_STOP_TIMEOUT_MS,
});

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
