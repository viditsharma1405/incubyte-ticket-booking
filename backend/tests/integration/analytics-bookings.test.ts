import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ANALYTICS_NOW, seedBookingFixture } from '../helpers/analytics.js';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { createEvent } from '../helpers/events.js';

/**
 * Overview, event performance and trends against the hand-calculated fixture in
 * tests/helpers/analytics.ts (bookings #1-#8). Range 1-10 Dec 2026 (India) unless stated.
 */
const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => ANALYTICS_NOW } });
const DEC_1_10 = { from: '2026-12-01', to: '2026-12-10' };

let admin: Session;
let fx: Awaited<ReturnType<typeof seedBookingFixture>>;

async function data<T = Record<string, unknown>>(endpoint: string, query: Record<string, string>) {
  const res = await request(app)
    .get(`/api/admin/analytics/${endpoint}`)
    .query(query)
    .set(admin.headers);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: T }).data;
}

beforeEach(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  admin = await loginAs(app, 'admin@example.com');
  fx = await seedBookingFixture(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/admin/analytics/overview', () => {
  it('reports the bookings-made cohort and cancellations made separately', async () => {
    expect(await data('overview', DEC_1_10)).toEqual({
      range: { ...DEC_1_10, timeZone: 'Asia/Kolkata' },
      bookingsMade: {
        basis: 'booked_at',
        // #1, #2, #3, #6, #7 (#4 is 11 Dec 00:00, #5 is 30 Nov 23:59:59.999 in India)
        bookings: 5,
        tickets: 12, // 2 + 3 + 4 + 2 + 1
        grossValue: '460.00', // 100 + 150 + 120 + 60 + 30
        // #2 (cancelled on 15 Dec, after the range: still counted) and #6
        cancelled: { bookings: 2, tickets: 5, value: '210.00' },
        stillConfirmed: { bookings: 3, tickets: 7, value: '250.00' },
        netValue: '250.00', // 460 - 210
        cancellationRate: 40, // 2 / 5
      },
      // #5 (booked before the range) and #6; #2 was cancelled after the range.
      cancellationsMade: { basis: 'cancelled_at', cancellations: 2, tickets: 3, value: '110.00' },
    });
  });

  it('includes 00:00 IST on `from` and 23:59:59.999 IST on `to`, not 00:00 IST after (EC-AN-03…05)', async () => {
    const firstDay = await data<{ bookingsMade: { bookings: number } }>('overview', {
      from: '2026-12-01',
      to: '2026-12-01',
    });
    expect(firstDay.bookingsMade.bookings).toBe(1); // #1 at 18:30 UTC on 30 Nov
    const lastDay = await data<{ bookingsMade: { bookings: number; grossValue: string } }>(
      'overview',
      {
        from: '2026-12-10',
        to: '2026-12-10',
      },
    );
    expect(lastDay.bookingsMade).toMatchObject({ bookings: 1, grossValue: '120.00' }); // #3 only, not #4
    const dayBefore = await data<{ bookingsMade: { bookings: number } }>('overview', {
      from: '2026-11-30',
      to: '2026-11-30',
    });
    expect(dayBefore.bookingsMade.bookings).toBe(1); // #5 only, not #1
  });

  it('does not subtract cancellations of an earlier cohort from net value (EC-AN-09)', async () => {
    // 3-4 Dec: no booking made; #5 (an earlier booking) and #6 cancelled.
    expect(await data('overview', { from: '2026-12-03', to: '2026-12-04' })).toMatchObject({
      bookingsMade: {
        bookings: 0,
        tickets: 0,
        grossValue: '0.00',
        cancelled: { bookings: 0, tickets: 0, value: '0.00' },
        stillConfirmed: { bookings: 0, tickets: 0, value: '0.00' },
        netValue: '0.00',
        cancellationRate: null,
      },
      cancellationsMade: { cancellations: 2, tickets: 3, value: '110.00' },
    });
  });

  it('filters by event and by venue', async () => {
    expect(await data('overview', { ...DEC_1_10, eventId: fx.A.id })).toMatchObject({
      bookingsMade: {
        bookings: 2, // #1, #2
        tickets: 5,
        grossValue: '250.00',
        cancelled: { bookings: 1, tickets: 3, value: '150.00' },
        stillConfirmed: { bookings: 1, tickets: 2, value: '100.00' },
        netValue: '100.00',
        cancellationRate: 50,
      },
      cancellationsMade: { cancellations: 1, tickets: 1, value: '50.00' }, // #5
    });
    expect(await data('overview', { ...DEC_1_10, venueId: fx.B.venueId })).toMatchObject({
      bookingsMade: {
        bookings: 3, // #3, #6, #7
        tickets: 7,
        grossValue: '210.00',
        cancelled: { bookings: 1, tickets: 2, value: '60.00' },
        stillConfirmed: { bookings: 2, tickets: 5, value: '150.00' },
        netValue: '150.00',
        cancellationRate: 33.3, // 1 / 3, one decimal
      },
      cancellationsMade: { cancellations: 1, tickets: 2, value: '60.00' }, // #6
    });
  });
});

interface EventRow {
  id: string;
  name: string;
  removed: boolean;
  [key: string]: unknown;
}

describe('GET /api/admin/analytics/events', () => {
  it('lists events with bookings made in the range or starting in it, removed ones marked', async () => {
    const { events } = await data<{ events: EventRow[] }>('events', DEC_1_10);
    // C starts 8 Dec; A and B have bookings in the range; D and E have neither. Ordered by start.
    expect(events.map((e) => e.name)).toEqual(['Gamma Talk', 'Alpha Live', 'Beta Fest']);
    expect(events[1]).toEqual({
      id: fx.A.id,
      code: fx.A.code,
      name: 'Alpha Live',
      venue: 'Alpha Hall',
      city: expect.any(String) as string,
      startsAt: '2027-01-05T14:00:00.000Z',
      removed: false,
      bookings: 2,
      tickets: 5,
      grossValue: '250.00',
      cancelledBookings: 1,
      cancelledValue: '150.00',
      confirmedTickets: 2, // #1 (now); #2 and #5 are cancelled
      capacity: 7, // 5 seats left + 2 confirmed
      occupancy: 28.6, // 2 / 7
    });
    expect(events[2]).toMatchObject({
      name: 'Beta Fest',
      removed: true, // EC-AN-10
      bookings: 3,
      tickets: 7,
      grossValue: '210.00',
      cancelledBookings: 1,
      cancelledValue: '60.00',
      confirmedTickets: 6, // #3, #4 (booked after the range but confirmed now), #7
      capacity: 6,
      occupancy: 100,
    });
    // EC-AN-12: no seats and no confirmed tickets.
    expect(events[0]).toMatchObject({
      name: 'Gamma Talk',
      bookings: 0,
      tickets: 0,
      grossValue: '0.00',
      cancelledBookings: 0,
      cancelledValue: '0.00',
      confirmedTickets: 0,
      capacity: 0,
      occupancy: null,
    });
  });

  it('applies the event and venue filters', async () => {
    const byEvent = await data<{ events: EventRow[] }>('events', { ...DEC_1_10, eventId: fx.B.id });
    expect(byEvent.events.map((e) => e.name)).toEqual(['Beta Fest']);
    const byVenue = await data<{ events: EventRow[] }>('events', {
      ...DEC_1_10,
      venueId: fx.C.venueId,
    });
    expect(byVenue.events.map((e) => e.name)).toEqual(['Gamma Talk']);
  });

  it('shows the higher capacity and lower occupancy after add-seats (EC-AN-11)', async () => {
    const res = await request(app)
      .post(`/api/events/${fx.A.id}/add-seats`)
      .set(admin.headers)
      .send({ seats: 3 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const { events } = await data<{ events: EventRow[] }>('events', {
      ...DEC_1_10,
      eventId: fx.A.id,
    });
    expect(events[0]).toMatchObject({ confirmedTickets: 2, capacity: 10, occupancy: 20 });
  });

  it('lists an event starting on the last day of the range, not one starting the day after', async () => {
    const last = await createEvent(prisma, {
      name: 'Last Day',
      startsAt: new Date('2026-12-10T18:29:00.000Z'), // 10 Dec 23:59 India
    });
    await createEvent(prisma, { name: 'Next Day', startsAt: new Date('2026-12-10T18:30:00.000Z') });
    const { events } = await data<{ events: EventRow[] }>('events', DEC_1_10);
    expect(events.map((e) => e.name)).toEqual([
      'Gamma Talk',
      'Last Day',
      'Alpha Live',
      'Beta Fest',
    ]);
    expect(events[1]).toMatchObject({ id: last.id, capacity: 100, occupancy: 0 });
  });
});

interface Bucket {
  start: string;
  end: string;
  bookingsMade: { bookings: number; tickets: number; value: string };
  cancellationsMade: { cancellations: number; tickets: number; value: string };
}
const zero = {
  bookingsMade: { bookings: 0, tickets: 0, value: '0.00' },
  cancellationsMade: { cancellations: 0, tickets: 0, value: '0.00' },
};
const made = (bookings: number, tickets: number, value: string) => ({ bookings, tickets, value });
const cancelled = (cancellations: number, tickets: number, value: string) => ({
  cancellations,
  tickets,
  value,
});

describe('GET /api/admin/analytics/trends', () => {
  it('defaults to daily buckets, zero-filled, with separate series', async () => {
    const result = await data<{ granularity: string; buckets: Bucket[] }>('trends', DEC_1_10);
    expect(result.granularity).toBe('day');
    const day = (d: number) => `2026-12-${String(d).padStart(2, '0')}`;
    const expected: Bucket[] = Array.from({ length: 10 }, (_, i) => ({
      start: day(i + 1),
      end: day(i + 1),
      ...zero,
    }));
    expected[0]!.bookingsMade = made(1, 2, '100.00'); // #1
    expected[1]!.bookingsMade = made(1, 2, '60.00'); // #6
    expected[2]!.cancellationsMade = cancelled(1, 1, '50.00'); // #5
    expected[3]!.cancellationsMade = cancelled(1, 2, '60.00'); // #6
    expected[4]!.bookingsMade = made(1, 3, '150.00'); // #2
    expected[5]!.bookingsMade = made(1, 1, '30.00'); // #7
    expected[9]!.bookingsMade = made(1, 4, '120.00'); // #3
    expect(result.buckets).toEqual(expected);
  });

  it('uses Monday weeks, clips the first and last, and zero-fills empty weeks (EC-AN-13)', async () => {
    // 1 Dec 2026 is a Tuesday.
    const result = await data<{ granularity: string; buckets: Bucket[] }>('trends', {
      from: '2026-12-01',
      to: '2026-12-31',
      granularity: 'week',
    });
    expect(result.granularity).toBe('week');
    expect(result.buckets).toEqual([
      {
        start: '2026-12-01',
        end: '2026-12-06',
        bookingsMade: made(4, 8, '340.00'), // #1, #6, #2, #7
        cancellationsMade: cancelled(2, 3, '110.00'), // #5, #6
      },
      {
        start: '2026-12-07',
        end: '2026-12-13',
        bookingsMade: made(2, 5, '150.00'),
        cancellationsMade: zero.cancellationsMade,
      }, // #3, #4
      {
        start: '2026-12-14',
        end: '2026-12-20',
        bookingsMade: zero.bookingsMade,
        cancellationsMade: cancelled(1, 3, '150.00'),
      }, // #2
      { start: '2026-12-21', end: '2026-12-27', ...zero },
      { start: '2026-12-28', end: '2026-12-31', ...zero },
    ]);
  });

  it('uses calendar months, clipped to the range', async () => {
    const result = await data<{ buckets: Bucket[] }>('trends', {
      from: '2026-11-15',
      to: '2027-01-10',
      granularity: 'month',
    });
    expect(result.buckets).toEqual([
      {
        start: '2026-11-15',
        end: '2026-11-30',
        bookingsMade: made(1, 1, '50.00'),
        cancellationsMade: zero.cancellationsMade,
      }, // #5
      {
        start: '2026-12-01',
        end: '2026-12-31',
        bookingsMade: made(6, 13, '490.00'), // #1, #2, #3, #4, #6, #7
        cancellationsMade: cancelled(3, 6, '260.00'), // #5, #6, #2
      },
      { start: '2027-01-01', end: '2027-01-10', ...zero },
    ]);
  });

  it('filters trends by event', async () => {
    const result = await data<{ buckets: Bucket[] }>('trends', {
      ...DEC_1_10,
      granularity: 'week',
      eventId: fx.A.id,
    });
    expect(result.buckets).toEqual([
      {
        start: '2026-12-01',
        end: '2026-12-06',
        bookingsMade: made(2, 5, '250.00'),
        cancellationsMade: cancelled(1, 1, '50.00'),
      },
      { start: '2026-12-07', end: '2026-12-10', ...zero },
    ]);
  });
});
