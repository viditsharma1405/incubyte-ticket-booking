import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPgSeatFeed, type SeatMessage } from '../../src/modules/live/index.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { createEvent } from '../helpers/events.js';

/* The PostgreSQL LISTEN feed behind live seat counts (ADR-022), against the real database. */

const prisma = createTestPrisma();
const url = process.env['DATABASE_URL'] ?? '';
const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
let feed: ReturnType<typeof createPgSeatFeed> | undefined;

const nextMessage = (match: (m: SeatMessage) => boolean, timeoutMs = 5_000) =>
  new Promise<SeatMessage>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no message in time')), timeoutMs);
    const stop = feed!.subscribe((message) => {
      if (!match(message)) return;
      clearTimeout(timer);
      stop();
      resolve(message);
    });
  });

beforeEach(async () => {
  await resetDatabase(prisma);
  logger.warn.mockClear();
});

afterEach(async () => {
  await feed?.close();
  feed = undefined;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('PostgreSQL seat feed', () => {
  it('reconnects after its connection is killed, asks streams to resync, and hears changes again', async () => {
    feed = createPgSeatFeed({ connectionString: url, logger, retryMs: 50 });
    await feed.ready();
    const event = await createEvent(prisma, { seatsAvailable: 10 });
    const resync = nextMessage((m) => m.type === 'resync');

    // Only this test database's listener: pg_stat_activity covers every database on the server,
    // and the dev or E2E API may be listening there too.
    await prisma.$executeRawUnsafe(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE query IN ('LISTEN event_seats', 'LISTEN waitlist_entries')
         AND datname = current_database()
         AND pid <> pg_backend_pid()`,
    );

    await expect(resync).resolves.toEqual({ type: 'resync' });
    expect(logger.warn).toHaveBeenCalled();
    const change = nextMessage((m) => m.type === 'seats');
    await prisma.event.update({ where: { id: event.id }, data: { seatsAvailable: 9 } });
    await expect(change).resolves.toEqual({
      type: 'seats',
      change: { id: event.id, seatsAvailable: 9, removed: false },
    });
  });

  it('ignores a malformed notification on the channel and logs it', async () => {
    feed = createPgSeatFeed({ connectionString: url, logger });
    await feed.ready();
    const listener = vi.fn();
    feed.subscribe(listener);

    await prisma.$executeRawUnsafe(`SELECT pg_notify('event_seats', '{"id":"not-a-uuid"}')`);

    await vi.waitFor(() =>
      expect(logger.warn).toHaveBeenCalledWith('Ignored a malformed seat notification'),
    );
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps retrying while the database is unreachable, and stops when closed', async () => {
    const unreachable = new URL(url);
    unreachable.port = '1'; // nothing listens there
    feed = createPgSeatFeed({ connectionString: unreachable.toString(), logger, retryMs: 20 });

    await vi.waitFor(() => expect(logger.warn.mock.calls.length).toBeGreaterThanOrEqual(2));
    await feed.close();
    const calls = logger.warn.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(logger.warn.mock.calls.length).toBe(calls);
  });
});
