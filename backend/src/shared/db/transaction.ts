import type { Prisma } from '../../generated/prisma/client.js';
import type { Database } from './prisma.js';

export type Transaction = Prisma.TransactionClient;

/**
 * Runs `work` in one READ COMMITTED transaction (database-design 6.6). Any error rolls
 * everything back. The client's settings bound the waits (createPrismaClient, ISS-05): maxWait
 * for a connection, timeout for the transaction, lock_timeout for row locks.
 */
export function inTransaction<T>(db: Database, work: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.$transaction(work);
}
