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
