import { existsSync } from 'node:fs';
import { createApp } from './app.js';
import { ConfigError, parseEnv } from './config/env.js';
import { createPrismaClient } from './shared/db/prisma.js';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

let env;
try {
  env = parseEnv(process.env);
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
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
const app = createApp({ db, config: env });

const server = app.listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down`);
  server.close(() => {
    void db.$disconnect().finally(() => process.exit(0));
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
