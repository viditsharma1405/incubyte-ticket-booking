import { Prisma } from '../../src/generated/prisma/client.js';
import type { Database } from '../../src/shared/db/prisma.js';
import { createUser } from './auth.js';
import { createEvent } from './events.js';

/** "Now" for analytics tests: 20 Dec 2026, 11:30 in India. */
export const ANALYTICS_NOW = new Date('2026-12-20T06:00:00.000Z');

/** Inserts a booking with exact instants (the API would use the clock). */
export async function insertBooking(
  db: Database,
  {
    userId,
    eventId,
    tickets,
    unitPrice,
    bookedAt,
    cancelledAt = null,
  }: {
    userId: string;
    eventId: string;
    tickets: number;
    unitPrice: string;
    bookedAt: string;
    cancelledAt?: string | null;
  },
) {
  return db.booking.create({
    data: {
      userId,
      eventId,
      tickets,
      unitPrice,
      totalPrice: new Prisma.Decimal(unitPrice).times(tickets).toFixed(2),
      status: cancelledAt === null ? 'confirmed' : 'cancelled',
      bookedAt: new Date(bookedAt),
      // A whole cancellation, recorded like the API records it (ADR-027).
      ...(cancelledAt === null
        ? {}
        : {
            cancelledTickets: tickets,
            cancelledAt: new Date(cancelledAt),
            cancellations: { create: { tickets, cancelledAt: new Date(cancelledAt) } },
          }),
    },
  });
}

/**
 * The bookings fixture used by the overview, events and trends tests. India is UTC+05:30, so
 * India midnight is 18:30 UTC the day before. Bookings (# = comment labels in the tests):
 *
 * | #  | event | tickets x price | booked (India)        | cancelled (India) |
 * | 1  | A     | 2 x 50.00       | 1 Dec 00:00:00.000    | -                 |
 * | 2  | A     | 3 x 50.00       | 5 Dec 15:30           | 15 Dec 15:30      |
 * | 3  | B     | 4 x 30.00       | 10 Dec 23:59:59.999   | -                 |
 * | 4  | B     | 1 x 30.00       | 11 Dec 00:00:00.000   | -                 |
 * | 5  | A     | 1 x 50.00       | 30 Nov 23:59:59.999   | 3 Dec 10:30       |
 * | 6  | B     | 2 x 30.00       | 2 Dec 10:30           | 4 Dec 10:30       |
 * | 7  | B     | 1 x 30.00       | 6 Dec 10:30           | -                 |
 * | 8  | E     | 1 x 10.00       | 1 Nov 10:30           | -                 |
 *
 * Events: A (venue 1, starts 5 Jan 2027, 5 seats left), B (venue 2, starts 20 Jan 2027,
 * 0 seats left, removed), C (venue 3, starts 8 Dec 2026, 0 seats, no bookings),
 * D (starts 1 Feb 2027, no bookings), E (starts 15 Nov 2026, one old booking).
 */
export async function seedBookingFixture(db: Database) {
  const customer = await createUser(db, { email: 'buyer@example.com' });
  const A = await createEvent(db, {
    name: 'Alpha Live',
    venue: 'Alpha Hall',
    startsAt: new Date('2027-01-05T14:00:00.000Z'),
    ticketPrice: '50.00',
    seatsAvailable: 5,
  });
  const B = await createEvent(db, {
    name: 'Beta Fest',
    venue: 'Beta Grounds',
    startsAt: new Date('2027-01-20T14:00:00.000Z'),
    ticketPrice: '30.00',
    seatsAvailable: 0,
    deletedAt: new Date('2026-12-12T06:00:00.000Z'),
  });
  const C = await createEvent(db, {
    name: 'Gamma Talk',
    venue: 'Gamma Room',
    startsAt: new Date('2026-12-08T12:00:00.000Z'),
    ticketPrice: '20.00',
    seatsAvailable: 0,
  });
  const D = await createEvent(db, {
    name: 'Delta Show',
    venue: 'Delta Club',
    startsAt: new Date('2027-02-01T14:00:00.000Z'),
  });
  const E = await createEvent(db, {
    name: 'Epsilon Night',
    venue: 'Epsilon Bar',
    startsAt: new Date('2026-11-15T14:00:00.000Z'),
    ticketPrice: '10.00',
  });
  const book = (
    event: { id: string },
    tickets: number,
    unitPrice: string,
    bookedAt: string,
    cancelledAt: string | null = null,
  ) =>
    insertBooking(db, {
      userId: customer.id,
      eventId: event.id,
      tickets,
      unitPrice,
      bookedAt,
      cancelledAt,
    });
  await book(A, 2, '50.00', '2026-11-30T18:30:00.000Z'); // 1
  await book(A, 3, '50.00', '2026-12-05T10:00:00.000Z', '2026-12-15T10:00:00.000Z'); // 2
  await book(B, 4, '30.00', '2026-12-10T18:29:59.999Z'); // 3
  await book(B, 1, '30.00', '2026-12-10T18:30:00.000Z'); // 4
  await book(A, 1, '50.00', '2026-11-30T18:29:59.999Z', '2026-12-03T05:00:00.000Z'); // 5
  await book(B, 2, '30.00', '2026-12-02T05:00:00.000Z', '2026-12-04T05:00:00.000Z'); // 6
  await book(B, 1, '30.00', '2026-12-06T05:00:00.000Z'); // 7
  await book(E, 1, '10.00', '2026-11-01T05:00:00.000Z'); // 8
  return { customer, A, B, C, D, E };
}
