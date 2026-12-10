import type { Prisma } from '../../generated/prisma/client.js';
import type { Database } from './prisma.js';

export type Transaction = Prisma.TransactionClient;

/**
 * Runs `work` in one READ COMMITTED transaction (database-design 6.6). Any error rolls
 * everything back. maxWait bounds waiting for a connection; timeout bounds the transaction.
 */
export function inTransaction<T>(db: Database, work: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.$transaction(work, { maxWait: 5_000, timeout: 10_000 });
}
