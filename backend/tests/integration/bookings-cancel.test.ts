import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createSettableClock, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createEvent, inFuture } from '../helpers/events.js';
import { expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
const clock = createSettableClock(NOW);
const app = createTestApp(prisma, { clock });
const MISSING_ID = '6f1c0f4e-3a52-4c55-9d5e-2b8a7c9d0e1f';
const HALF_HOUR = 30 * 60 * 1000; // within the 1 h session, so one login covers the test

let owner: Session;
let other: Session;
let admin: Session;
let event: Awaited<ReturnType<typeof createEvent>>;
let bookingId: string;

const cancel = (id: string, session: Session = owner, body: object = {}) =>
  request(app).post(`/api/bookings/${id}/cancel`).set(session.headers).send(body);
const seats = async () =>
  (await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).seatsAvailable;
const statusOf = async (id = bookingId) =>
  (await prisma.booking.findUniqueOrThrow({ where: { id } })).status;

beforeEach(async () => {
  await resetDatabase(prisma);
  clock.set(NOW);
  await createUser(prisma, { email: 'owner@example.com' });
  await createUser(prisma, { email: 'other@example.com' });
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  owner = await loginAs(app, 'owner@example.com');
  other = await loginAs(app, 'other@example.com');
  admin = await loginAs(app, 'admin@example.com');
  event = await createEvent(prisma, {
    code: 'ROCK',
    seatsAvailable: 10,
    startsAt: inFuture(HALF_HOUR),
  });
  const res = await request(app)
    .post(`/api/events/${event.id}/book`)
    .set(owner.headers)
    .send({ tickets: 4 });
  bookingId = (res.body as { data: { id: string } }).data.id;
  expect(await seats()).toBe(6);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /api/bookings/:id/cancel (FR-BKG-04, FR-BKG-08)', () => {
  it('cancels: 200 with the cancelled booking, seats restored (EC-CAN-01)', async () => {
    clock.advanceSeconds(60);

    const res = await cancel(bookingId);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      data: {
        id: bookingId,
        tickets: 4,
        status: 'cancelled',
        cancelledAt: new Date(NOW.getTime() + 60_000).toISOString(),
        cancellable: false,
        event: { id: event.id, removed: false },
      },
    });
    await expect(seats()).resolves.toBe(10);
    await expect(statusOf()).resolves.toBe('cancelled');
  });

  it('frees the seats for others to book', async () => {
    await cancel(bookingId);

    const res = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set(other.headers)
      .send({ tickets: 10 });

    expect(res.status).toBe(201);
  });

  it('ignores fields other than tickets (ADR-027: tickets now selects a partial cancel)', async () => {
    expect((await cancel(bookingId, owner, { status: 'confirmed', price: '0' })).status).toBe(200);
    await expect(seats()).resolves.toBe(10);
  });

  it('cancels 1 ms before the start', async () => {
    clock.set(new Date(event.startsAt.getTime() - 1));

    expect((await cancel(bookingId)).status).toBe(200);
  });

  describe('second cancellation (409 BOOKING_ALREADY_CANCELLED, EC-CAN-04)', () => {
    it('does not restore the seats again', async () => {
      await cancel(bookingId);

      expectError(await cancel(bookingId), 409, 'BOOKING_ALREADY_CANCELLED');
      await expect(seats()).resolves.toBe(10);
    });
  });

  describe('only the owner may cancel (403 NOT_BOOKING_OWNER, nothing changes)', () => {
    it('another user (EC-CAN-02)', async () => {
      expectError(await cancel(bookingId, other), 403, 'NOT_BOOKING_OWNER');
      await expect(statusOf()).resolves.toBe('confirmed');
      await expect(seats()).resolves.toBe(6);
    });

    it('an admin who is not the owner (EC-CAN-03)', async () => {
      expectError(await cancel(bookingId, admin), 403, 'NOT_BOOKING_OWNER');
      await expect(statusOf()).resolves.toBe('confirmed');
    });

    it('another user on an already cancelled booking still gets 403, not 409', async () => {
      await cancel(bookingId);

      expectError(await cancel(bookingId, other), 403, 'NOT_BOOKING_OWNER');
    });
  });

  describe('started events (409 EVENT_STARTED, nothing changes, EC-CAN-05/06)', () => {
    it('when the event starts exactly now', async () => {
      clock.set(event.startsAt);

      expectError(await cancel(bookingId), 409, 'EVENT_STARTED');
      await expect(statusOf()).resolves.toBe('confirmed');
      await expect(seats()).resolves.toBe(6);
    });

    it('after the start', async () => {
      clock.set(new Date(event.startsAt.getTime() + 1000));

      expectError(await cancel(bookingId), 409, 'EVENT_STARTED');
      await expect(seats()).resolves.toBe(6);
    });
  });

  describe('removed events (ADR-006)', () => {
    it('still lets the owner cancel; seats return to the hidden event', async () => {
      await request(app).delete(`/api/events/${event.id}`).set(admin.headers);

      const res = await cancel(bookingId);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ data: { status: 'cancelled', event: { removed: true } } });
      await expect(seats()).resolves.toBe(10);
      const list = await request(app).get('/api/events').set('Cookie', owner.headers.Cookie);
      expect(list.body).toEqual({ data: [] });
    });
  });

  describe('missing bookings (404 BOOKING_NOT_FOUND, EC-CAN-07)', () => {
    it('for an unknown id', async () => {
      expectError(await cancel(MISSING_ID), 404, 'BOOKING_NOT_FOUND');
    });

    it('for a malformed id (ADR-013)', async () => {
      expectError(await cancel('12'), 404, 'BOOKING_NOT_FOUND');
    });
  });

  describe('authentication and CSRF', () => {
    it('rejects a request without a session with 401 (EC-CAN-11)', async () => {
      expectError(
        await request(app).post(`/api/bookings/${bookingId}/cancel`),
        401,
        'UNAUTHENTICATED',
      );
      await expect(statusOf()).resolves.toBe('confirmed');
    });

    it('rejects the owner without the CSRF token with 403', async () => {
      const res = await request(app)
        .post(`/api/bookings/${bookingId}/cancel`)
        .set('Cookie', owner.headers.Cookie);

      expectError(res, 403, 'CSRF_REJECTED');
      await expect(statusOf()).resolves.toBe('confirmed');
    });
  });
});
