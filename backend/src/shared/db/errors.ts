import { Prisma } from '../../generated/prisma/client.js';

/** True when PostgreSQL rejected a write because of a unique constraint (Prisma P2002). */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
