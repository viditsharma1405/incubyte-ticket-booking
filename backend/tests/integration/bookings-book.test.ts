import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { DAY, NOW, createEvent, inFuture } from '../helpers/events.js';
import { detailFields, expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
const app = createTestApp(prisma, {
  clock: { now: () => NOW },
  config: { MAX_TICKETS_PER_BOOKING: '50' },
});
const MISSING_ID = '6f1c0f4e-3a52-4c55-9d5e-2b8a7c9d0e1f';

let user: Session;
let admin: Session;
let userId: string;
let event: Awaited<ReturnType<typeof createEvent>>;

const book = (id: string, body: unknown, session: Session = user) =>
  request(app)
    .post(`/api/events/${id}/book`)
    .set(session.headers)
    .send(body as object);
const seatsOf = async (id = event.id) =>
  (await prisma.event.findUniqueOrThrow({ where: { id } })).seatsAvailable;
const bookingCount = () => prisma.booking.count();

beforeEach(async () => {
  await resetDatabase(prisma);
  userId = (await createUser(prisma, { email: 'user@example.com', name: 'Asha Rao' })).id;
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  user = await loginAs(app, 'user@example.com');
  admin = await loginAs(app, 'admin@example.com');
  event = await createEvent(prisma, {
    code: 'ROCK-2027',
    name: 'Rock Night',
    ticketPrice: '19.99',
    seatsAvailable: 10,
    startsAt: inFuture(10 * DAY),
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /api/events/:id/book (FR-BKG-01, 05..07)', () => {
  it('books tickets: 201 with the booking, seats reduced, price snapshot stored (EC-BKG-01, 21)', async () => {
    const res = await book(event.id, { tickets: 3 });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      data: {
        id: expect.any(String) as unknown,
        tickets: 3,
        unitPrice: '19.99',
        totalPrice: '59.97',
        status: 'confirmed',
        bookedAt: NOW.toISOString(),
        cancelledAt: null,
        cancellable: true,
        cancelledTickets: 0,
        confirmedTickets: 3,
        confirmedTotal: '59.97',
        cancellations: [],
        event: {
          id: event.id,
          code: 'ROCK-2027',
          name: 'Rock Night',
          venue: 'City Arena',
          city: expect.any(String) as unknown,
          category: 'concert',
          startsAt: event.startsAt.toISOString(),
          removed: false,
        },
      },
    });
    await expect(seatsOf()).resolves.toBe(7);
    const stored = await prisma.booking.findFirstOrThrow();
    expect({
      ...stored,
      unitPrice: stored.unitPrice.toFixed(2),
      totalPrice: stored.totalPrice.toFixed(2),
    }).toEqual({
      id: (res.body as { data: { id: string } }).data.id,
      userId,
      eventId: event.id,
      tickets: 3,
      unitPrice: '19.99',
      totalPrice: '59.97',
      status: 'confirmed',
      cancelledTickets: 0,
      bookedAt: NOW,
      cancelledAt: null,
    });
  });

  it('allows booking exactly the seats available, leaving 0 (EC-BKG-07)', async () => {
    expect((await book(event.id, { tickets: 10 })).status).toBe(201);
    await expect(seatsOf()).resolves.toBe(0);
  });

  it('keeps the booking-time price when the admin changes the price later (BR-05)', async () => {
    await book(event.id, { tickets: 2 });

    await request(app)
      .put(`/api/events/${event.id}`)
      .set(admin.headers)
      .send({ ticketPrice: '99.00' });

    const stored = await prisma.booking.findFirstOrThrow();
    expect([stored.unitPrice.toFixed(2), stored.totalPrice.toFixed(2)]).toEqual(['19.99', '39.98']);
  });

  it('books a free event with a total of 0.00', async () => {
    const free = await createEvent(prisma, { ticketPrice: '0.00' });

    expect((await book(free.id, { tickets: 4 })).body).toMatchObject({
      data: { unitPrice: '0.00', totalPrice: '0.00' },
    });
  });

  describe('admins cannot book (AMB-18 revised 2026-12-11, EC-BKG-13)', () => {
    it('refuses with 403 FORBIDDEN and changes nothing', async () => {
      expectError(await book(event.id, { tickets: 1 }, admin), 403, 'FORBIDDEN');

      await expect(bookingCount()).resolves.toBe(0);
      await expect(seatsOf()).resolves.toBe(10);
    });

    it('checks the role before the request body (api-design check order)', async () => {
      expectError(await book(event.id, { tickets: 0 }, admin), 403, 'FORBIDDEN');
    });
  });

  it('creates a separate booking each time the same user books again (AMB-19, EC-BKG-14)', async () => {
    await book(event.id, { tickets: 1 });
    await book(event.id, { tickets: 2 });

    await expect(bookingCount()).resolves.toBe(2);
    await expect(seatsOf()).resolves.toBe(7);
  });

  describe('not enough seats (409 INSUFFICIENT_SEATS, nothing changes)', () => {
    it('one ticket more than available names the seats left (EC-BKG-06)', async () => {
      const error = expectError(await book(event.id, { tickets: 11 }), 409, 'INSUFFICIENT_SEATS');

      expect(error.message).toBe('Only 10 seats are available for this event.');
      await expect(seatsOf()).resolves.toBe(10);
      await expect(bookingCount()).resolves.toBe(0);
    });

    it('a sold-out event says so (EC-BKG-08)', async () => {
      const soldOut = await createEvent(prisma, { seatsAvailable: 0 });

      const error = expectError(await book(soldOut.id, { tickets: 1 }), 409, 'INSUFFICIENT_SEATS');

      expect(error.message).toBe('This event is sold out.');
      await expect(bookingCount()).resolves.toBe(0);
    });
  });

  describe('started events (409 EVENT_STARTED, nothing changes)', () => {
    it('when the event starts exactly now (EC-BKG-10)', async () => {
      const started = await createEvent(prisma, { startsAt: NOW, seatsAvailable: 5 });

      expectError(await book(started.id, { tickets: 1 }), 409, 'EVENT_STARTED');
      await expect(seatsOf(started.id)).resolves.toBe(5);
      await expect(bookingCount()).resolves.toBe(0);
    });

    it('when the event is in the past (EC-BKG-09)', async () => {
      const past = await createEvent(prisma, { startsAt: inFuture(-DAY), seatsAvailable: 5 });

      expectError(await book(past.id, { tickets: 1 }), 409, 'EVENT_STARTED');
      await expect(seatsOf(past.id)).resolves.toBe(5);
    });

    it('but books an event starting 1 ms from now', async () => {
      const soon = await createEvent(prisma, { startsAt: inFuture(1) });

      expect((await book(soon.id, { tickets: 1 })).status).toBe(201);
    });
  });

  describe('missing events (404 EVENT_NOT_FOUND, EC-BKG-11)', () => {
    it('for a deleted event, even with seats left (FR-EVT-06)', async () => {
      const deleted = await createEvent(prisma, { seatsAvailable: 5, deletedAt: NOW });

      expectError(await book(deleted.id, { tickets: 1 }), 404, 'EVENT_NOT_FOUND');
      await expect(seatsOf(deleted.id)).resolves.toBe(5);
      await expect(bookingCount()).resolves.toBe(0);
    });

    it('for an event deleted through the API', async () => {
      await request(app).delete(`/api/events/${event.id}`).set(admin.headers);

      expectError(await book(event.id, { tickets: 1 }), 404, 'EVENT_NOT_FOUND');
    });

    it('for an unknown id', async () => {
      expectError(await book(MISSING_ID, { tickets: 1 }), 404, 'EVENT_NOT_FOUND');
    });

    it('for a malformed id (ADR-013)', async () => {
      expectError(await book('abc', { tickets: 1 }), 404, 'EVENT_NOT_FOUND');
    });
  });

  describe('invalid ticket quantities (400 on tickets, nothing changes, EC-BKG-02..05, 20)', () => {
    it.each([
      ['zero', { tickets: 0 }],
      ['a negative number', { tickets: -1 }],
      ['a fraction', { tickets: 1.5 }],
      ['a numeric string', { tickets: '2' }],
      ['null', { tickets: null }],
      ['a boolean', { tickets: true }],
      ['an array', { tickets: [2] }],
      ['no tickets field', {}],
      ['more than MAX_TICKETS_PER_BOOKING', { tickets: 51 }],
      ['a value beyond the integer range', { tickets: 1e12 }],
    ])('%s', async (_case, body) => {
      const error = expectError(await book(event.id, body), 400, 'VALIDATION_ERROR');

      expect(detailFields(error)).toEqual(['tickets']);
      await expect(seatsOf()).resolves.toBe(10);
      await expect(bookingCount()).resolves.toBe(0);
    });

    it('validates the quantity before looking the event up', async () => {
      expectError(await book(MISSING_ID, { tickets: 0 }), 400, 'VALIDATION_ERROR');
    });
  });

  describe('authentication and CSRF', () => {
    it('rejects a request without a session with 401 (EC-BKG-12)', async () => {
      const res = await request(app).post(`/api/events/${event.id}/book`).send({ tickets: 1 });

      expectError(res, 401, 'UNAUTHENTICATED');
      await expect(bookingCount()).resolves.toBe(0);
    });

    it('rejects a request without the CSRF token with 403', async () => {
      const res = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Cookie', user.headers.Cookie)
        .send({ tickets: 1 });

      expectError(res, 403, 'CSRF_REJECTED');
      await expect(seatsOf()).resolves.toBe(10);
    });
  });
});
