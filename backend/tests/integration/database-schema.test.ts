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
  venueId?: string;
  startsAt?: Date;
  category?: string;
  price?: string;
  seats?: number;
  deletedAt?: Date | null;
}

async function insertVenue(name: string, city = 'Testpur', active = true): Promise<string> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO venues (name, city, is_active) VALUES (${name}, ${city}, ${active}) RETURNING id`;
  return rows[0]!.id;
}

/** Each event gets its own new venue unless one is given, so dates never clash by accident. */
async function insertEvent(o: EventRow = {}): Promise<string> {
  const venueId = o.venueId ?? (await insertVenue(`Hall ${crypto.randomUUID()}`));
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO events (code, name, venue_id, category, starts_at, ticket_price, seats_available, deleted_at)
    VALUES (${o.code ?? `TEST-${Math.floor(Math.random() * 1e9)}`}, ${o.name ?? 'Rock Night'},
            ${venueId}::uuid, ${o.category ?? 'concert'}::event_category,
            ${o.startsAt ?? new Date('2030-01-01T12:00:00Z')}, ${o.price ?? '49.99'}::numeric,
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
  /** Defaults to all tickets for a cancelled booking, none otherwise (ADR-027 CHECK). */
  cancelledTickets?: number;
}

async function insertBooking(o: BookingRow): Promise<void> {
  const tickets = o.tickets ?? 2;
  const unit = o.unitPrice ?? '49.99';
  const total = o.totalPrice ?? (Number(unit) * tickets).toFixed(2);
  const cancelled = o.cancelledTickets ?? (o.status === 'cancelled' ? tickets : 0);
  await prisma.$executeRaw`
    INSERT INTO bookings (user_id, event_id, tickets, unit_price, total_price, status, booked_at,
                          cancelled_at, cancelled_tickets)
    VALUES (${o.userId}::uuid, ${o.eventId}::uuid, ${tickets}, ${unit}::numeric, ${total}::numeric,
            ${o.status ?? 'confirmed'}::booking_status, now(), ${o.cancelledAt ?? null}, ${cancelled})`;
}

describe('migrations', () => {
  it('creates the users, venues, events and bookings tables', async () => {
    const rows = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('users', 'venues', 'events', 'bookings')
      ORDER BY table_name`;
    expect(rows.map((r) => r.table_name)).toEqual(['bookings', 'events', 'users', 'venues']);
  });

  it('loads 20-30 well-known Indian venues, all active and distinct (ADR-019)', async () => {
    const venues = await prisma.venue.findMany({ where: { isPredefined: true } });

    expect(venues.length).toBeGreaterThanOrEqual(20);
    expect(venues.length).toBeLessThanOrEqual(30);
    expect(venues.every((venue) => venue.isActive)).toBe(true);
    const keys = venues.map((v) => `${v.name.toLowerCase()}|${v.city.toLowerCase()}`);
    expect(new Set(keys).size).toBe(venues.length);
    // The city tells apart venues with the same name.
    expect(
      venues
        .filter((v) => v.name === 'Jawaharlal Nehru Stadium')
        .map((v) => v.city)
        .sort(),
    ).toEqual(['Kochi', 'New Delhi']);
  });

  it('creates the partial indexes that ignore soft-deleted events', async () => {
    const rows = await prisma.$queryRaw<{ indexname: string; indexdef: string }[]>`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE tablename = 'events' AND indexname IN ('events_upcoming_idx', 'events_category_starts_at_idx')
      ORDER BY indexname`;
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.indexdef).toContain('WHERE (deleted_at IS NULL)');
  });

  it('indexes bookings by booked_at and cancellations by cancelled_at (analytics, ADR-027)', async () => {
    const rows = await prisma.$queryRaw<{ indexname: string; indexdef: string }[]>`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE indexname IN ('bookings_booked_at_idx', 'bookings_cancelled_at_idx',
                          'booking_cancellations_cancelled_at_idx',
                          'booking_cancellations_booking_id_cancelled_at_idx')
      ORDER BY indexname`;
    // bookings_cancelled_at_idx (Phase 13) was dropped: cancellation times live in the history.
    expect(rows.map((row) => row.indexdef)).toEqual([
      'CREATE INDEX booking_cancellations_booking_id_cancelled_at_idx ON public.booking_cancellations USING btree (booking_id, cancelled_at)',
      'CREATE INDEX booking_cancellations_cancelled_at_idx ON public.booking_cancellations USING btree (cancelled_at)',
      'CREATE INDEX bookings_booked_at_idx ON public.bookings USING btree (booked_at)',
    ]);
  });
});

describe('Prisma client', () => {
  it('round-trips users, events and bookings with exact decimal money', async () => {
    const user = await prisma.user.create({
      data: { name: 'Asha Rao', email: 'asha@example.com', passwordHash: 'hash' },
    });
    const venue = await prisma.venue.create({ data: { name: 'City Arena', city: 'Pune' } });
    const event = await prisma.event.create({
      data: {
        code: 'ROCK-2030',
        name: 'Rock Night',
        venueId: venue.id,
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

    const booking = await prisma.booking.findFirstOrThrow({
      include: { event: { include: { venue: true } }, user: true },
    });

    expect(user.role).toBe('user');
    expect(booking.status).toBe('confirmed');
    expect(booking.cancelledAt).toBeNull();
    expect(booking.totalPrice.toFixed(2)).toBe('59.97');
    expect(booking.event.code).toBe('ROCK-2030');
    expect(booking.event.venue).toMatchObject({ name: 'City Arena', city: 'Pune', isActive: true });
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

  it('rejects a blank name', async () => {
    await expectSqlState(insertEvent({ name: ' ' }), CHECK);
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

describe('venues constraints (ADR-019)', () => {
  it('rejects the same name and city again, ignoring case', async () => {
    await insertVenue('Sunset Lawn', 'Goa');

    await expectSqlState(insertVenue('SUNSET LAWN', 'goa'), UNIQUE);
    await expectSqlState(insertVenue('wankhede stadium', 'MUMBAI'), UNIQUE); // a listed venue
  });

  it('allows the same name in another city', async () => {
    await insertVenue('Sunset Lawn', 'Goa');

    await expect(insertVenue('Sunset Lawn', 'Pune')).resolves.toEqual(expect.any(String));
  });

  it.each([
    ['a blank name', '', 'Goa'],
    ['a name with outer spaces', ' Sunset Lawn', 'Goa'],
    ['a name with double spaces', 'Sunset  Lawn', 'Goa'],
    ['a blank city', 'Sunset Lawn', ' '],
    ['a city with outer spaces', 'Sunset Lawn', 'Goa '],
  ])('stores names and cities normalised only: rejects %s', async (_case, name, city) => {
    await expectSqlState(insertVenue(name, city), CHECK);
  });

  it('rejects an event at a venue that does not exist', async () => {
    await expectSqlState(insertEvent({ venueId: crypto.randomUUID() }), FOREIGN_KEY);
  });

  it('refuses to delete a venue that has events (ON DELETE RESTRICT)', async () => {
    const venueId = await insertVenue('Sunset Lawn', 'Goa');
    await insertEvent({ venueId });

    await expectSqlState(
      prisma.$executeRaw`DELETE FROM venues WHERE id = ${venueId}::uuid`,
      FOREIGN_KEY,
    );
  });
});

describe('one active event per venue per calendar date in India (ADR-019)', () => {
  // 2030-01-01 in India (UTC+05:30) runs from 2029-12-31T18:30:00Z to 2030-01-01T18:29:59.999Z.
  let venueId: string;

  beforeEach(async () => {
    venueId = await insertVenue('Sunset Lawn', 'Goa');
    await insertEvent({ venueId, startsAt: new Date('2030-01-01T12:00:00Z') });
  });

  it('rejects another event at the venue on the same date, whatever the time', async () => {
    await expectSqlState(
      insertEvent({ venueId, startsAt: new Date('2029-12-31T18:30:00Z') }),
      UNIQUE,
    );
    await expectSqlState(
      insertEvent({ venueId, startsAt: new Date('2030-01-01T18:29:59.999Z') }),
      UNIQUE,
    );
  });

  it('allows the venue on the next and the previous date in India', async () => {
    await insertEvent({ venueId, startsAt: new Date('2030-01-01T18:30:00Z') });
    await insertEvent({ venueId, startsAt: new Date('2029-12-31T18:29:59.999Z') });

    await expect(prisma.event.count({ where: { venueId } })).resolves.toBe(3);
  });

  it('allows another venue on the same date and time', async () => {
    const other = await insertVenue('Riverside Grounds', 'Goa');

    await insertEvent({ venueId: other, startsAt: new Date('2030-01-01T12:00:00Z') });
  });

  it('ignores soft-deleted events, in both directions', async () => {
    const other = await insertVenue('Riverside Grounds', 'Goa');
    await insertEvent({
      venueId: other,
      startsAt: new Date('2030-01-01T12:00:00Z'),
      deletedAt: new Date(),
    });

    await insertEvent({ venueId: other, startsAt: new Date('2030-01-01T15:00:00Z') });
    await insertEvent({
      venueId,
      startsAt: new Date('2030-01-01T09:00:00Z'),
      deletedAt: new Date(),
    });
  });

  it('also guards updates that move an event onto an occupied date', async () => {
    const id = await insertEvent({ venueId, startsAt: new Date('2030-01-05T12:00:00Z') });

    await expectSqlState(
      prisma.$executeRaw`UPDATE events SET starts_at = '2030-01-01T08:00:00Z' WHERE id = ${id}::uuid`,
      UNIQUE,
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
