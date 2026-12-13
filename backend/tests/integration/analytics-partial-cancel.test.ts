import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ANALYTICS_NOW } from '../helpers/analytics.js';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { createEvent } from '../helpers/events.js';

/**
 * Analytics with partial cancellations (ADR-027, FR-AN-08, EC-PC-11, AMB-47). Hand-calculated,
 * one event at ₹100.00 a ticket, 10 seats still on sale. India is UTC+05:30; every instant below
 * is mid-morning in India on the same calendar date.
 *
 *   X: 5 tickets booked 10 Dec; 2 cancelled 12 Dec           -> confirmed, 3 left
 *   Y: 3 tickets booked 10 Dec; 1 cancelled 11 Dec, 2 on 12 Dec -> cancelled
 *
 * Bookings made 10-12 Dec: 2 bookings, 8 tickets, ₹800.00. Cancelled since: 1 booking (Y),
 * 5 tickets, ₹500.00. Still confirmed: 1 booking (X), 3 tickets, ₹300.00. Rate: 1/2 = 50.0.
 * Cancellations made 10-12 Dec: 3 cancellations, 5 tickets, ₹500.00; on 11 Dec alone: 1, 1, ₹100.00.
 */
const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => ANALYTICS_NOW } });
const DEC_10_12 = { from: '2026-12-10', to: '2026-12-12' };

let admin: Session;
let eventId: string;

async function data<T = Record<string, unknown>>(endpoint: string, query: Record<string, string>) {
  const res = await request(app)
    .get(`/api/admin/analytics/${endpoint}`)
    .query({ ...query, eventId })
    .set(admin.headers);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: T }).data;
}

beforeEach(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  const customer = await createUser(prisma, { email: 'buyer@example.com' });
  admin = await loginAs(app, 'admin@example.com');
  const event = await createEvent(prisma, {
    code: 'PART',
    ticketPrice: '100.00',
    seatsAvailable: 10,
    startsAt: new Date('2026-12-30T14:00:00Z'),
  });
  eventId = event.id;
  const booking = (tickets: number, bookedAt: string) => ({
    userId: customer.id,
    eventId,
    tickets,
    unitPrice: '100.00',
    totalPrice: (100 * tickets).toFixed(2),
    bookedAt: new Date(bookedAt),
  });
  await prisma.booking.create({
    data: {
      ...booking(5, '2026-12-10T05:00:00Z'),
      status: 'confirmed',
      cancelledTickets: 2,
      cancellations: { create: [{ tickets: 2, cancelledAt: new Date('2026-12-12T05:00:00Z') }] },
    },
  });
  await prisma.booking.create({
    data: {
      ...booking(3, '2026-12-10T06:00:00Z'),
      status: 'cancelled',
      cancelledTickets: 3,
      cancelledAt: new Date('2026-12-12T06:00:00Z'),
      cancellations: {
        create: [
          { tickets: 1, cancelledAt: new Date('2026-12-11T05:00:00Z') },
          { tickets: 2, cancelledAt: new Date('2026-12-12T06:00:00Z') },
        ],
      },
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('analytics with partial cancellations (FR-AN-08)', () => {
  it('overview splits the cohort by ticket and counts each cancellation', async () => {
    expect(await data('overview', DEC_10_12)).toMatchObject({
      bookingsMade: {
        bookings: 2,
        tickets: 8,
        grossValue: '800.00',
        cancelled: { bookings: 1, tickets: 5, value: '500.00' },
        stillConfirmed: { bookings: 1, tickets: 3, value: '300.00' },
        netValue: '300.00',
        cancellationRate: 50,
      },
      cancellationsMade: { basis: 'cancelled_at', cancellations: 3, tickets: 5, value: '500.00' },
    });
  });

  it('counts a partial cancellation on its own day', async () => {
    expect(await data('overview', { from: '2026-12-11', to: '2026-12-11' })).toMatchObject({
      bookingsMade: { bookings: 0, tickets: 0 },
      cancellationsMade: { cancellations: 1, tickets: 1, value: '100.00' },
    });
  });

  it('event performance: cancelled value includes partial cancels; confirmed tickets are what is left', async () => {
    const { events } = await data<{ events: Record<string, unknown>[] }>('events', DEC_10_12);
    expect(events).toEqual([
      expect.objectContaining({
        id: eventId,
        bookings: 2,
        tickets: 8,
        grossValue: '800.00',
        cancelledBookings: 1,
        cancelledValue: '500.00',
        confirmedTickets: 3,
        capacity: 13,
        occupancy: 23.1,
      }),
    ]);
  });

  it('daily trends put each cancellation in its own bucket', async () => {
    const { buckets } = await data<{ buckets: unknown[] }>('trends', {
      ...DEC_10_12,
      granularity: 'day',
    });
    expect(buckets).toEqual([
      {
        start: '2026-12-10',
        end: '2026-12-10',
        bookingsMade: { bookings: 2, tickets: 8, value: '800.00' },
        cancellationsMade: { cancellations: 0, tickets: 0, value: '0.00' },
      },
      {
        start: '2026-12-11',
        end: '2026-12-11',
        bookingsMade: { bookings: 0, tickets: 0, value: '0.00' },
        cancellationsMade: { cancellations: 1, tickets: 1, value: '100.00' },
      },
      {
        start: '2026-12-12',
        end: '2026-12-12',
        bookingsMade: { bookings: 0, tickets: 0, value: '0.00' },
        cancellationsMade: { cancellations: 2, tickets: 4, value: '400.00' },
      },
    ]);
  });
});
