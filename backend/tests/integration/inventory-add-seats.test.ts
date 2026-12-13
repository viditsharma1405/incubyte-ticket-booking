import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import {
  DAY,
  NOW,
  capacityOf as capacityOfEvent,
  createConfirmedBooking,
  createEvent,
  inFuture,
} from '../helpers/events.js';
import { detailFields, expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
// A small capacity limit makes the boundary easy to reach.
const app = createTestApp(prisma, {
  clock: { now: () => NOW },
  config: { MAX_SEATS_PER_EVENT: '1000' },
});
const MISSING_ID = '6f1c0f4e-3a52-4c55-9d5e-2b8a7c9d0e1f';

let admin: Session;
let user: Session;
let buyerId: string;
let event: Awaited<ReturnType<typeof createEvent>>;
const addSeats = (id: string, body: unknown, session: Session = admin) =>
  request(app)
    .post(`/api/events/${id}/add-seats`)
    .set(session.headers)
    .send(body as object);
const seatsOf = async (id = event.id) =>
  (await prisma.event.findUniqueOrThrow({ where: { id } })).seatsAvailable;
const capacityOf = async (id = event.id) => (await capacityOfEvent(prisma, id)).capacity;

beforeEach(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  buyerId = (await createUser(prisma, { email: 'user@example.com' })).id;
  admin = await loginAs(app, 'admin@example.com');
  user = await loginAs(app, 'user@example.com');
  event = await createEvent(prisma, { seatsAvailable: 40, startsAt: inFuture(10 * DAY) });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /api/events/:id/add-seats (FR-BKG-02)', () => {
  it('adds the seats and returns the updated event (EC-SEAT-01)', async () => {
    const res = await addSeats(event.id, { seats: 50 });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      data: { id: event.id, seatsAvailable: 90, ticketPrice: '25.00' },
    });
    await expect(seatsOf()).resolves.toBe(90);
  });

  it('grows both available seats and total capacity by exactly N', async () => {
    await createConfirmedBooking(prisma, { userId: buyerId, eventId: event.id, tickets: 60 });
    const before = { available: await seatsOf(), capacity: await capacityOf() };

    await addSeats(event.id, { seats: 25 });

    expect({ available: await seatsOf(), capacity: await capacityOf() }).toEqual({
      available: before.available + 25,
      capacity: before.capacity + 25,
    });
  });

  it('adds seats to a sold-out event', async () => {
    const soldOut = await createEvent(prisma, { seatsAvailable: 0 });

    expect((await addSeats(soldOut.id, { seats: 5 })).body).toMatchObject({
      data: { seatsAvailable: 5 },
    });
  });

  describe('capacity limit MAX_SEATS_PER_EVENT (ADR-015)', () => {
    beforeEach(async () => {
      await createConfirmedBooking(prisma, { userId: buyerId, eventId: event.id, tickets: 60 });
    });

    it('allows reaching the limit exactly (40 available + 60 confirmed + 900)', async () => {
      expect((await addSeats(event.id, { seats: 900 })).status).toBe(200);
      await expect(capacityOf()).resolves.toBe(1000);
    });

    it('rejects one seat more with 409 SEAT_LIMIT_EXCEEDED and changes nothing', async () => {
      expectError(await addSeats(event.id, { seats: 901 }), 409, 'SEAT_LIMIT_EXCEEDED');
      await expect(seatsOf()).resolves.toBe(40);
    });

    it('does not count cancelled bookings', async () => {
      await prisma.booking.create({
        data: {
          userId: buyerId,
          eventId: event.id,
          tickets: 500,
          unitPrice: '25.00',
          totalPrice: '12500.00',
          status: 'cancelled',
          cancelledTickets: 500,
          bookedAt: NOW,
          cancelledAt: NOW,
        },
      });

      expect((await addSeats(event.id, { seats: 900 })).status).toBe(200);
    });

    it('counts only the still-confirmed tickets of a partly cancelled booking (ADR-027)', async () => {
      // 300 booked, 299 cancelled: 1 counts. 40 + 60 + 1 + 899 = 1000.
      await prisma.booking.create({
        data: {
          userId: buyerId,
          eventId: event.id,
          tickets: 300,
          unitPrice: '25.00',
          totalPrice: '7500.00',
          status: 'confirmed',
          cancelledTickets: 299,
          bookedAt: NOW,
        },
      });

      expectError(await addSeats(event.id, { seats: 900 }), 409, 'SEAT_LIMIT_EXCEEDED');
      expect((await addSeats(event.id, { seats: 899 })).status).toBe(200);
    });
  });

  it('never exceeds the capacity limit when additions race (the event row lock)', async () => {
    // 40 available + 60 confirmed = 100; each request alone fits (100 + 500 <= 1000), both don't.
    await createConfirmedBooking(prisma, { userId: buyerId, eventId: event.id, tickets: 60 });

    for (let round = 0; round < 5; round += 1) {
      await prisma.event.update({ where: { id: event.id }, data: { seatsAvailable: 40 } });
      const results = await Promise.all([
        addSeats(event.id, { seats: 500 }),
        addSeats(event.id, { seats: 500 }),
      ]);

      expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
      await expect(capacityOf()).resolves.toBe(600);
    }
  });

  it('applies concurrent additions without losing any (EC-SEAT-07)', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => addSeats(event.id, { seats: 3 })),
    );

    expect(results.map((res) => res.status)).toEqual(Array(10).fill(200));
    await expect(seatsOf()).resolves.toBe(70);
  });

  describe('invalid amounts (400, seats unchanged, EC-SEAT-02/06)', () => {
    it.each([
      ['zero', { seats: 0 }],
      ['a negative number', { seats: -5 }],
      ['a fraction', { seats: 1.5 }],
      ['a numeric string', { seats: '5' }],
      ['null', { seats: null }],
      ['a boolean', { seats: true }],
      ['no seats field', {}],
      ['more than MAX_SEATS_PER_EVENT in one request', { seats: 1001 }],
      ['a value beyond the integer range', { seats: 1e12 }],
    ])('%s', async (_case, body) => {
      const error = expectError(await addSeats(event.id, body), 400, 'VALIDATION_ERROR');

      expect(detailFields(error)).toEqual(['seats']);
      await expect(seatsOf()).resolves.toBe(40);
    });

    it('validates the amount before looking the event up', async () => {
      expectError(await addSeats(MISSING_ID, { seats: 0 }), 400, 'VALIDATION_ERROR');
    });
  });

  describe('not found (404 EVENT_NOT_FOUND, EC-SEAT-04)', () => {
    it('for an unknown id', async () => {
      expectError(await addSeats(MISSING_ID, { seats: 5 }), 404, 'EVENT_NOT_FOUND');
    });

    it('for a malformed id', async () => {
      expectError(await addSeats('not-a-uuid', { seats: 5 }), 404, 'EVENT_NOT_FOUND');
    });

    it('for a deleted event, leaving its seats unchanged (EC-EVT-25)', async () => {
      const deleted = await createEvent(prisma, { seatsAvailable: 7, deletedAt: NOW });

      expectError(await addSeats(deleted.id, { seats: 5 }), 404, 'EVENT_NOT_FOUND');
      await expect(seatsOf(deleted.id)).resolves.toBe(7);
    });
  });

  describe('started events (409 EVENT_STARTED, EC-SEAT-05, AMB-14)', () => {
    it('when the event starts exactly now', async () => {
      const started = await createEvent(prisma, { startsAt: NOW, seatsAvailable: 3 });

      expectError(await addSeats(started.id, { seats: 5 }), 409, 'EVENT_STARTED');
      await expect(seatsOf(started.id)).resolves.toBe(3);
    });

    it('when the event is in the past', async () => {
      const past = await createEvent(prisma, { startsAt: inFuture(-DAY) });

      expectError(await addSeats(past.id, { seats: 5 }), 409, 'EVENT_STARTED');
    });
  });

  describe('authorization', () => {
    it('rejects a normal user with 403 and changes nothing (EC-SEAT-03)', async () => {
      expectError(await addSeats(event.id, { seats: 5 }, user), 403, 'FORBIDDEN');
      await expect(seatsOf()).resolves.toBe(40);
    });

    it('rejects a request without a session with 401', async () => {
      const res = await request(app).post(`/api/events/${event.id}/add-seats`).send({ seats: 5 });

      expectError(res, 401, 'UNAUTHENTICATED');
    });

    it('rejects an admin request without the CSRF token', async () => {
      const res = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Cookie', admin.headers.Cookie)
        .send({ seats: 5 });

      expectError(res, 403, 'CSRF_REJECTED');
      await expect(seatsOf()).resolves.toBe(40);
    });
  });
});
