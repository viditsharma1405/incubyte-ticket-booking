import { Prisma } from '../../generated/prisma/client.js';

/** True when PostgreSQL rejected a write because of a unique constraint (Prisma P2002). */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * The unique index a P2002 violated (e.g. events_code_key), as reported by the pg driver
 * adapter; undefined for other errors.
 */
export function violatedUniqueIndex(error: unknown): string | undefined {
  if (!isUniqueViolation(error)) return undefined;
  const meta = (error as Prisma.PrismaClientKnownRequestError).meta;
  const cause = (meta?.['driverAdapterError'] as { cause?: { constraint?: { index?: unknown } } })
    ?.cause;
  const index = cause?.constraint?.index;
  return typeof index === 'string' ? index : undefined;
}

/** True when an update/delete found no row matching its where clause (Prisma P2025). */
export function isRecordNotFound(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}

/** SQLSTATEs of statements PostgreSQL cancelled: lock_timeout and statement_timeout. */
const CANCELLED_BY_TIMEOUT = new Set(['55P03', '57014']);

/**
 * True when the database was too busy to answer in time (ISS-05): no free pool connection,
 * a transaction that could not start or expired (P2028), or a lock wait / statement cancelled
 * by PostgreSQL. Each happens before COMMIT, so the transaction was rolled back.
 */
export function isDatabaseBusy(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2028') return true;
    const cause = (error.meta?.['driverAdapterError'] as { cause?: { code?: unknown } } | undefined)
      ?.cause;
    return typeof cause?.code === 'string' && CANCELLED_BY_TIMEOUT.has(cause.code);
  }
  // pg's Pool reports a connection that could not be obtained within connectionTimeoutMillis.
  return error instanceof Error && error.message === 'timeout exceeded when trying to connect';
}
