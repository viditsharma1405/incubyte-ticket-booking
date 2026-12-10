import { createPrismaClient } from '../../src/shared/db/prisma.js';

/** Prisma client connected to the test database (DATABASE_URL is the _test URL in this project). */
export function createTestPrisma() {
  const url = process.env['DATABASE_URL'];
  if (!url?.includes('_test')) {
    throw new Error('Integration tests must run against the _test database.');
  }
  return createPrismaClient(url);
}

/** Silent logger for tests that deliberately trigger errors. */
export const silentLogger = { error: () => undefined };

type Prisma = ReturnType<typeof createTestPrisma>;

/** Empties every table between tests. */
export async function resetDatabase(prisma: Prisma): Promise<void> {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE bookings, events, users RESTART IDENTITY CASCADE');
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
