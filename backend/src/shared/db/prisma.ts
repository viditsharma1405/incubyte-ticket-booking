import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';

export type Database = PrismaClient;

/** Pool size and the bounds on every database wait (ISS-05; DB_* settings in config/env.ts). */
export interface DatabaseSettings {
  /** Most open connections. */
  poolMax: number;
  /** Longest wait for a free connection; also the transaction start limit (maxWait). */
  poolTimeoutMs: number;
  /** PostgreSQL lock_timeout: a lock wait longer than this is cancelled in the database. */
  lockTimeoutMs: number;
  /** PostgreSQL statement_timeout, and the limit for a whole interactive transaction. */
  statementTimeoutMs: number;
}

export const DEFAULT_DATABASE_SETTINGS: DatabaseSettings = {
  poolMax: 10,
  poolTimeoutMs: 5_000,
  lockTimeoutMs: 2_000,
  statementTimeoutMs: 10_000,
};

/**
 * Creates a Prisma client using the PostgreSQL driver adapter required by Prisma 7. The pg pool
 * sets lock_timeout and statement_timeout on every connection, because Prisma's own transaction
 * timeout does not interrupt a query that is waiting for a lock (observed in Phase 8).
 */
export function createPrismaClient(
  connectionString: string,
  settings: DatabaseSettings = DEFAULT_DATABASE_SETTINGS,
): Database {
  const adapter = new PrismaPg({
    connectionString,
    max: settings.poolMax,
    connectionTimeoutMillis: settings.poolTimeoutMs,
    lock_timeout: settings.lockTimeoutMs,
    statement_timeout: settings.statementTimeoutMs,
  });
  return new PrismaClient({
    adapter,
    transactionOptions: { maxWait: settings.poolTimeoutMs, timeout: settings.statementTimeoutMs },
  });
}
