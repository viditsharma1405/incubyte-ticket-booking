import { createPrismaClient } from '../../src/shared/db/prisma.js';
import { assertTestDatabaseUrl } from './test-database-guard.js';

/** Prisma client connected to the test database (DATABASE_URL is the _test URL in this project). */
export function createTestPrisma() {
  // In the integration project DATABASE_URL is set to TEST_DATABASE_URL (vitest.config.ts).
  return createPrismaClient(assertTestDatabaseUrl(process.env['DATABASE_URL']));
}

/** Silent logger for tests that deliberately trigger errors. */
export const silentLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

type Prisma = ReturnType<typeof createTestPrisma>;

/**
 * Empties every table between tests. The curated venue list (loaded by the migration, ADR-019)
 * stays, reactivated; venues added by tests are removed. Generated event codes restart at EVT-000001.
 */
export async function resetDatabase(prisma: Prisma): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE notification_attempts, notification_outbox, waitlist_wakeups, waitlist_entries, booking_cancellations, bookings, events, users RESTART IDENTITY CASCADE',
  );
  await prisma.$executeRawUnsafe('DELETE FROM venues WHERE NOT is_predefined');
  await prisma.$executeRawUnsafe('UPDATE venues SET is_active = true WHERE NOT is_active');
  await prisma.$executeRawUnsafe('ALTER SEQUENCE event_code_seq RESTART');
}

/**
 * Asserts that a database operation fails with the given PostgreSQL SQLSTATE
 * (23505 unique, 23514 check, 23503 foreign key, 22P02 invalid enum value).
 */
export async function expectSqlState(operation: Promise<unknown>, sqlState: string): Promise<void> {
  let caught: unknown;
  try {
    await operation;
  } catch (error) {
    caught = error;
  }
  if (caught === undefined) {
    throw new Error(`Expected the database to reject the operation with SQLSTATE ${sqlState}.`);
  }
  const message = caught instanceof Error ? caught.message : JSON.stringify(caught);
  const text = `${message} ${JSON.stringify(caught, Object.getOwnPropertyNames(caught))}`;
  if (!text.includes(sqlState)) {
    throw new Error(`Expected SQLSTATE ${sqlState}, got: ${text}`);
  }
}
