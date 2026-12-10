import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPrisma, expectSqlState, resetDatabase } from '../helpers/database.js';

/**
 * Verifies the schema and every constraint from docs/database-design.md §3.
 * Rows are inserted with raw SQL so the tests prove the DATABASE enforces each rule,
 * independently of application validation (NFR-11).
 */
const prisma = createTestPrisma();

const UNIQUE = '23505';
const CHECK = '23514';
const FOREIGN_KEY = '23503';
const INVALID_ENUM = '22P02';
const STRING_TOO_LONG = '22001';

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase(prisma);
});

async function insertUser(overrides: { name?: string; email?: string } = {}): Promise<string> {
  const name = overrides.name ?? 'Asha Rao';
  const email = overrides.email ?? `user-${crypto.randomUUID()}@example.com`;
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO users (name, email, password_hash) VALUES (${name}, ${email}, 'hash') RETURNING id`;
  return rows[0]!.id;
}

interface EventRow {
  code?: string;
  name?: string;
  venue?: string;
  category?: string;
  price?: string;
  seats?: number;
  deletedAt?: Date | null;
}

async function insertEvent(o: EventRow = {}): Promise<string> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO events (code, name, venue, category, starts_at, ticket_price, seats_available, deleted_at)
    VALUES (${o.code ?? `EVT-${Math.floor(Math.random() * 1e9)}`}, ${o.name ?? 'Rock Night'},
            ${o.venue ?? 'City Arena'}, ${o.category ?? 'concert'}::event_category,
            ${new Date('2030-01-01T18:00:00Z')}, ${o.price ?? '49.99'}::numeric,
            ${o.seats ?? 100}, ${o.deletedAt ?? null})
    RETURNING id`;
  return rows[0]!.id;
}

interface BookingRow {
  userId: string;
  eventId: string;
  tickets?: number;
  unitPrice?: string;
  totalPrice?: string;
  status?: 'confirmed' | 'cancelled';
  cancelledAt?: Date | null;
}

async function insertBooking(o: BookingRow): Promise<void> {
  const tickets = o.tickets ?? 2;
  const unit = o.unitPrice ?? '49.99';
  const total = o.totalPrice ?? (Number(unit) * tickets).toFixed(2);
  await prisma.$executeRaw`
    INSERT INTO bookings (user_id, event_id, tickets, unit_price, total_price, status, booked_at, cancelled_at)
    VALUES (${o.userId}::uuid, ${o.eventId}::uuid, ${tickets}, ${unit}::numeric, ${total}::numeric,
            ${o.status ?? 'confirmed'}::booking_status, now(), ${o.cancelledAt ?? null})`;
}

describe('migrations', () => {
  it('creates the users, events and bookings tables', async () => {
    const rows = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('users', 'events', 'bookings')
      ORDER BY table_name`;
    expect(rows.map((r) => r.table_name)).toEqual(['bookings', 'events', 'users']);
  });

  it('creates the partial indexes that ignore soft-deleted events', async () => {
    const rows = await prisma.$queryRaw<{ indexname: string; indexdef: string }[]>`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE tablename = 'events' AND indexname IN ('events_upcoming_idx', 'events_category_starts_at_idx')
      ORDER BY indexname`;
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.indexdef).toContain('WHERE (deleted_at IS NULL)');
  });
});

describe('Prisma client', () => {
  it('round-trips users, events and bookings with exact decimal money', async () => {
    const user = await prisma.user.create({
      data: { name: 'Asha Rao', email: 'asha@example.com', passwordHash: 'hash' },
    });
    const event = await prisma.event.create({
      data: {
        code: 'ROCK-2030',
        name: 'Rock Night',
        venue: 'City Arena',
        category: 'concert',
        startsAt: new Date('2030-03-01T14:00:00Z'),
        ticketPrice: '19.99',
        seatsAvailable: 10,
      },
    });
    await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: event.id,
        tickets: 3,
        unitPrice: '19.99',
        totalPrice: '59.97',
        bookedAt: new Date(),
      },
    });

    const booking = await prisma.booking.findFirstOrThrow({ include: { event: true, user: true } });

    expect(user.role).toBe('user');
    expect(booking.status).toBe('confirmed');
    expect(booking.cancelledAt).toBeNull();
    expect(booking.totalPrice.toFixed(2)).toBe('59.97');
    expect(booking.event.code).toBe('ROCK-2030');
    expect(booking.user.email).toBe('asha@example.com');
  });
});

describe('users constraints', () => {
  it('rejects a duplicate email', async () => {
    await insertUser({ email: 'asha@example.com' });
    await expectSqlState(insertUser({ email: 'asha@example.com' }), UNIQUE);
  });

  it('rejects an email that is not lowercase', async () => {
    await expectSqlState(insertUser({ email: 'Asha@Example.com' }), CHECK);
  });

  it('rejects a blank name', async () => {
    await expectSqlState(insertUser({ name: '   ' }), CHECK);
  });
});

describe('events constraints', () => {
  it('rejects a duplicate code, even when the other event is soft-deleted (ADR-006)', async () => {
    await insertEvent({ code: 'ROCK-2030', deletedAt: new Date() });
    await expectSqlState(insertEvent({ code: 'ROCK-2030' }), UNIQUE);
  });

  it.each(['rock-2030', 'R', 'ROCK 2030', 'ROCK_2030'])(
    'rejects the malformed code %j',
    async (code) => {
      await expectSqlState(insertEvent({ code }), CHECK);
    },
  );

  it('rejects a code longer than 30 characters (column length)', async () => {
    await expectSqlState(insertEvent({ code: 'A'.repeat(31) }), STRING_TOO_LONG);
  });

  it('rejects a blank name or venue', async () => {
    await expectSqlState(insertEvent({ name: ' ' }), CHECK);
    await expectSqlState(insertEvent({ venue: '' }), CHECK);
  });

  it('rejects an unknown category', async () => {
    await expectSqlState(insertEvent({ category: 'opera' }), INVALID_ENUM);
  });

  it('rejects a negative ticket price and accepts a free event', async () => {
    await expectSqlState(insertEvent({ price: '-0.01' }), CHECK);
    await expect(insertEvent({ price: '0' })).resolves.toBeTypeOf('string');
  });

  it('keeps seats available between 0 and 1 000 000 000', async () => {
    await expectSqlState(insertEvent({ seats: -1 }), CHECK);
    await expectSqlState(insertEvent({ seats: 1_000_000_001 }), CHECK);
    await expect(insertEvent({ seats: 0 })).resolves.toBeTypeOf('string');
    await expect(insertEvent({ seats: 1_000_000_000 })).resolves.toBeTypeOf('string');
  });

  it('can never go below zero seats through an update (oversell backstop)', async () => {
    const id = await insertEvent({ seats: 1 });
    await expectSqlState(
      prisma.$executeRaw`UPDATE events SET seats_available = seats_available - 2 WHERE id = ${id}::uuid`,
      CHECK,
    );
  });
});

describe('bookings constraints', () => {
  let userId: string;
  let eventId: string;

  beforeEach(async () => {
    userId = await insertUser();
    eventId = await insertEvent();
  });

  it('keeps tickets between 1 and 1 000 000', async () => {
    await expectSqlState(insertBooking({ userId, eventId, tickets: 0 }), CHECK);
    await expectSqlState(
      insertBooking({ userId, eventId, tickets: 1_000_001, unitPrice: '1.00' }),
      CHECK,
    );
  });

  it('requires total price to equal unit price × tickets', async () => {
    await expectSqlState(
      insertBooking({ userId, eventId, tickets: 2, unitPrice: '49.99', totalPrice: '100.00' }),
      CHECK,
    );
  });

  it('stores the largest possible total without numeric overflow', async () => {
    await expect(
      insertBooking({
        userId,
        eventId,
        tickets: 1_000_000,
        unitPrice: '99999999.99',
        totalPrice: '99999999990000.00',
      }),
    ).resolves.toBeUndefined();
  });

  it('requires cancelled_at exactly when the booking is cancelled', async () => {
    await expectSqlState(
      insertBooking({ userId, eventId, status: 'cancelled', cancelledAt: null }),
      CHECK,
    );
    await expectSqlState(
      insertBooking({ userId, eventId, status: 'confirmed', cancelledAt: new Date() }),
      CHECK,
    );
    await expect(
      insertBooking({ userId, eventId, status: 'cancelled', cancelledAt: new Date() }),
    ).resolves.toBeUndefined();
  });

  it('rejects bookings for users or events that do not exist', async () => {
    const missing = '00000000-0000-0000-0000-000000000000';
    await expectSqlState(insertBooking({ userId: missing, eventId }), FOREIGN_KEY);
    await expectSqlState(insertBooking({ userId, eventId: missing }), FOREIGN_KEY);
  });

  it('refuses to hard-delete an event or user that has bookings (ON DELETE RESTRICT)', async () => {
    await insertBooking({ userId, eventId });
    await expectSqlState(
      prisma.$executeRaw`DELETE FROM events WHERE id = ${eventId}::uuid`,
      FOREIGN_KEY,
    );
    await expectSqlState(
      prisma.$executeRaw`DELETE FROM users WHERE id = ${userId}::uuid`,
      FOREIGN_KEY,
    );
  });
});
