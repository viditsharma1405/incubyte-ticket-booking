import { describe, expect, it } from 'vitest';
import { Prisma } from '../../generated/prisma/client.js';
import { isDatabaseBusy } from './errors.js';

const known = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('failed', { code, clientVersion: 'test', meta });

/** How the pg driver adapter reports a PostgreSQL error (observed with Prisma 7.10.1). */
const postgres = (sqlState: string) =>
  known('P2010', {
    driverAdapterError: { name: 'DriverAdapterError', cause: { kind: 'postgres', code: sqlState } },
  });

describe('isDatabaseBusy (ISS-05)', () => {
  it.each([
    ['a transaction that could not start within maxWait (P2028)', known('P2028')],
    ['a transaction that expired before commit (P2028)', known('P2028', { operation: 'commit' })],
    ['a lock wait cancelled by lock_timeout (55P03)', postgres('55P03')],
    ['a statement cancelled by statement_timeout (57014)', postgres('57014')],
    ['no free pool connection in time (pg)', new Error('timeout exceeded when trying to connect')],
  ])('recognises %s', (_case, error) => {
    expect(isDatabaseBusy(error)).toBe(true);
  });

  it.each([
    ['a unique violation', known('P2002')],
    ['a missing record', known('P2025')],
    ['another PostgreSQL error', postgres('23514')],
    ['an ordinary error', new Error('boom')],
    ['a non-error value', 'timeout exceeded when trying to connect'],
  ])('does not treat %s as busy', (_case, error) => {
    expect(isDatabaseBusy(error)).toBe(false);
  });
});
