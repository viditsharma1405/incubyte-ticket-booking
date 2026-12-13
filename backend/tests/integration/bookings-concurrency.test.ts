import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createEvent } from '../helpers/events.js';

/*
 * Many users book the same event at the same time (Phase 6 prompt §4, EC-BKG-15..18). Every
 * request is a real HTTP request with its own session; Promise.all sends them together and the
 * Prisma pool runs their transactions in parallel on PostgreSQL.
 */
const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => NOW } });
const USERS = 20;
const ROUNDS = 5;

let buyers: Session[];
let admin: Session;

const book = (eventId: string, tickets: number, session: Session) =>
  request(app).post(`/api/events/${eventId}/book`).set(session.headers).send({ tickets });
const statuses = (results: { status: number }[]) =>
  results.map((res) => res.status).sort((a, b) => a - b);
const count = (results: { status: number }[], status: number) =>
  results.filter((res) => res.status === status).length;

async function stateOf(eventId: string) {
  const event = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
  const confirmed = await prisma.booking.aggregate({
    _sum: { tickets: true },
    _count: true,
    where: { eventId, status: 'confirmed' },
  });
  return {
    seats: event.seatsAvailable,
    bookings: confirmed._count,
    bookedTickets: confirmed._sum.tickets ?? 0,
  };
}

beforeAll(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  for (let i = 0; i < USERS; i += 1) await createUser(prisma, { email: `buyer${i}@example.com` });
  admin = await loginAs(app, 'admin@example.com');
  buyers = await Promise.all(
    Array.from({ length: USERS }, (_, i) => loginAs(app, `buyer${i}@example.com`)),
  );
});

beforeEach(async () => {
  await prisma.bookingCancellation.deleteMany();
  await prisma.booking.deleteMany();
  // Cancellations leave waitlist wake-ups (ADR-024), which reference their event.
  await prisma.waitlistWakeup.deleteMany();
  await prisma.event.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('concurrent bookings never oversell (ADR-003)', () => {
  it('Scenario A: 10 seats, two users each request 7 -> exactly one succeeds', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const event = await createEvent(prisma, { seatsAvailable: 10 });

      const results = await Promise.all([
        book(event.id, 7, buyers[0]!),
        book(event.id, 7, buyers[1]!),
      ]);

      expect(statuses(results)).toEqual([201, 409]);
      expect(results.find((res) => res.status === 409)?.body).toMatchObject({
        error: {
          code: 'INSUFFICIENT_SEATS',
          message: 'Only 3 seats are available for this event.',
        },
      });
      await expect(stateOf(event.id)).resolves.toEqual({ seats: 3, bookings: 1, bookedTickets: 7 });
    }
  });

  it('Scenario B: 1 seat, 20 users request 1 ticket each -> exactly one succeeds (EC-BKG-15)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const event = await createEvent(prisma, { seatsAvailable: 1 });

      const results = await Promise.all(buyers.map((buyer) => book(event.id, 1, buyer)));

      expect([count(results, 201), count(results, 409)]).toEqual([1, USERS - 1]);
      await expect(stateOf(event.id)).resolves.toEqual({ seats: 0, bookings: 1, bookedTickets: 1 });
    }
  });

  it('10 seats, 20 users request 1 ticket each -> exactly 10 succeed, seats end at 0 (EC-BKG-16)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const event = await createEvent(prisma, { seatsAvailable: 10 });

      const results = await Promise.all(buyers.map((buyer) => book(event.id, 1, buyer)));

      expect([count(results, 201), count(results, 409)]).toEqual([10, 10]);
      await expect(stateOf(event.id)).resolves.toEqual({
        seats: 0,
        bookings: 10,
        bookedTickets: 10,
      });
    }
  });

  it('mixed quantities: seats + booked tickets always equal the starting capacity', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const event = await createEvent(prisma, { seatsAvailable: 25 });

      const results = await Promise.all(
        buyers.map((buyer, i) => book(event.id, (i % 4) + 1, buyer)),
      );

      const state = await stateOf(event.id);
      expect(state.seats + state.bookedTickets).toBe(25);
      expect(state.seats).toBeGreaterThanOrEqual(0);
      expect(state.bookings).toBe(count(results, 201));
      expect(count(results, 201) + count(results, 409)).toBe(USERS);
    }
  });

  it('bookings racing an admin add-seats: final seats = initial - booked + added (EC-BKG-17)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const event = await createEvent(prisma, { seatsAvailable: 5 });

      const [added, ...results] = await Promise.all([
        request(app)
          .post(`/api/events/${event.id}/add-seats`)
          .set(admin.headers)
          .send({ seats: 10 }),
        ...buyers.map((buyer) => book(event.id, 1, buyer)),
      ]);

      expect(added?.status).toBe(200);
      const state = await stateOf(event.id);
      expect(state.seats).toBe(5 + 10 - state.bookedTickets);
      expect(state.bookedTickets).toBe(count(results, 201));
      // At least the original 5 seats were sold; at most all 15.
      expect(count(results, 201)).toBeGreaterThanOrEqual(5);
      expect(count(results, 201)).toBeLessThanOrEqual(15);
    }
  });

  it('a booking racing a price change uses one consistent price (EC-BKG-18)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const event = await createEvent(prisma, { ticketPrice: '10.00', seatsAvailable: 100 });

      await Promise.all([
        request(app)
          .put(`/api/events/${event.id}`)
          .set(admin.headers)
          .send({ ticketPrice: '20.00' }),
        ...buyers.slice(0, 10).map((buyer) => book(event.id, 3, buyer)),
      ]);

      const stored = await prisma.booking.findMany({ where: { eventId: event.id } });
      expect(stored).toHaveLength(10);
      for (const booking of stored) {
        expect(['10.00', '20.00']).toContain(booking.unitPrice.toFixed(2));
        expect(booking.totalPrice.toFixed(2)).toBe(booking.unitPrice.times(3).toFixed(2));
      }
    }
  });
});
