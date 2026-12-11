import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { DAY, NOW, createConfirmedBooking, createEvent, inFuture } from '../helpers/events.js';
import { detailFields, expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => NOW } });
const MISSING_ID = '6f1c0f4e-3a52-4c55-9d5e-2b8a7c9d0e1f';

let admin: Session;
let user: Session;
let event: Awaited<ReturnType<typeof createEvent>>;
const update = (id: string, body: unknown, session: Session = admin) =>
  request(app)
    .put(`/api/events/${id}`)
    .set(session.headers)
    .send(body as object);
const reload = () => prisma.event.findUniqueOrThrow({ where: { id: event.id } });

beforeEach(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  await createUser(prisma, { email: 'user@example.com' });
  admin = await loginAs(app, 'admin@example.com');
  user = await loginAs(app, 'user@example.com');
  event = await createEvent(prisma, {
    code: 'ROCK-2027',
    name: 'Rock Night',
    ticketPrice: '49.99',
    seatsAvailable: 120,
    startsAt: inFuture(10 * DAY),
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('PUT /api/events/:id (FR-EVT-05)', () => {
  it('updates only the given fields and returns the event', async () => {
    const res = await update(event.id, { name: 'Rock Night Live' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      data: {
        id: event.id,
        code: 'ROCK-2027',
        name: 'Rock Night Live',
        ticketPrice: '49.99',
        seatsAvailable: 120,
      },
    });
    expect((await reload()).name).toBe('Rock Night Live');
  });

  it('updates every editable field at once', async () => {
    const res = await update(event.id, {
      code: 'rock-2027-b',
      name: 'Rock Night B',
      newVenue: { name: 'Open Air', city: 'Pune' },
      category: 'sports',
      startsAt: '2027-04-01T18:00:00+02:00',
      ticketPrice: '55',
    });

    expect(res.body).toMatchObject({
      data: {
        code: 'ROCK-2027-B',
        name: 'Rock Night B',
        venue: 'Open Air',
        city: 'Pune',
        category: 'sports',
        startsAt: '2027-04-01T16:00:00.000Z',
        ticketPrice: '55.00',
        seatsAvailable: 120,
      },
    });
  });

  it('allows keeping its own code, in any case (EC-EVT-15)', async () => {
    expect((await update(event.id, { code: 'rock-2027', name: 'Same Code' })).status).toBe(200);
  });

  it("rejects another event's code with 409 and changes nothing (EC-EVT-14)", async () => {
    await createEvent(prisma, { code: 'JAZZ-2027' });

    expectError(
      await update(event.id, { code: 'jazz-2027', name: 'Changed' }),
      409,
      'EVENT_CODE_TAKEN',
    );

    expect(await reload()).toEqual(event);
  });

  it("rejects a deleted event's code: codes stay reserved (ADR-006)", async () => {
    await createEvent(prisma, { code: 'OLD-2026', deletedAt: NOW });

    expectError(await update(event.id, { code: 'OLD-2026' }), 409, 'EVENT_CODE_TAKEN');
  });

  it('keeps the price of existing bookings when the price changes (EC-EVT-18)', async () => {
    const buyer = await prisma.user.findUniqueOrThrow({ where: { email: 'user@example.com' } });
    const booking = await createConfirmedBooking(prisma, {
      userId: buyer.id,
      eventId: event.id,
      tickets: 2,
      unitPrice: '49.99',
    });

    await update(event.id, { ticketPrice: 80 });

    const stored = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect([stored.unitPrice.toFixed(2), stored.totalPrice.toFixed(2)]).toEqual(['49.99', '99.98']);
  });

  it('refuses to change seats: they change only through add-seats (EC-EVT-19, AMB-12)', async () => {
    const error = expectError(
      await update(event.id, { seatsAvailable: 500 }),
      400,
      'VALIDATION_ERROR',
    );

    expect(error.details).toEqual([
      { field: 'seatsAvailable', message: expect.stringContaining('add-seats') as unknown },
    ]);
    expect((await reload()).seatsAvailable).toBe(120);
  });

  describe('not found (404 EVENT_NOT_FOUND)', () => {
    it('for an unknown id (EC-EVT-16)', async () => {
      expectError(await update(MISSING_ID, { name: 'X' }), 404, 'EVENT_NOT_FOUND');
    });

    it('for a malformed id (EC-EVT-17, ADR-013)', async () => {
      expectError(await update('not-a-uuid', { name: 'X' }), 404, 'EVENT_NOT_FOUND');
    });

    it('for a deleted event (EC-EVT-25)', async () => {
      const deleted = await createEvent(prisma, { deletedAt: NOW });

      expectError(await update(deleted.id, { name: 'X' }), 404, 'EVENT_NOT_FOUND');
    });
  });

  describe('started events cannot be changed (409 EVENT_STARTED)', () => {
    it('when the event starts exactly now', async () => {
      const started = await createEvent(prisma, { startsAt: NOW });

      expectError(await update(started.id, { name: 'X' }), 409, 'EVENT_STARTED');
    });

    it('when the event is in the past, leaving it unchanged', async () => {
      const past = await createEvent(prisma, { startsAt: inFuture(-DAY) });

      expectError(await update(past.id, { name: 'X' }), 409, 'EVENT_STARTED');
      expect((await prisma.event.findUniqueOrThrow({ where: { id: past.id } })).name).toBe(
        past.name,
      );
    });

    it('but an event starting 1 ms from now can still be changed', async () => {
      const soon = await createEvent(prisma, { startsAt: inFuture(1) });

      expect((await update(soon.id, { name: 'X' })).status).toBe(200);
    });
  });

  describe('validation (400, nothing changed)', () => {
    it.each([
      ['an empty body', {}, 'body'],
      ['only unknown fields', { colour: 'red' }, 'body'],
      ['a start time in the past (EC-EVT-20)', { startsAt: '2027-01-14T10:00:00Z' }, 'startsAt'],
      ['a start time exactly now', { startsAt: NOW.toISOString() }, 'startsAt'],
      ['a malformed code', { code: 'R' }, 'code'],
      ['a blank name', { name: ' ' }, 'name'],
      ['an unknown category', { category: 'opera' }, 'category'],
      ['a negative price', { ticketPrice: -5 }, 'ticketPrice'],
      ['a null field', { name: null }, 'name'],
    ])('rejects %s', async (_case, body, field) => {
      const error = expectError(await update(event.id, body), 400, 'VALIDATION_ERROR');

      expect(detailFields(error)).toEqual([field]);
      expect(await reload()).toEqual(event);
    });

    it('validates the body before looking the event up', async () => {
      expectError(await update(MISSING_ID, { ticketPrice: -5 }), 400, 'VALIDATION_ERROR');
    });
  });

  describe('authorization', () => {
    it('rejects a normal user with 403 and changes nothing (EC-EVT-13)', async () => {
      expectError(await update(event.id, { name: 'X' }, user), 403, 'FORBIDDEN');
      expect(await reload()).toEqual(event);
    });

    it('rejects a request without a session with 401', async () => {
      expectError(
        await request(app).put(`/api/events/${event.id}`).send({ name: 'X' }),
        401,
        'UNAUTHENTICATED',
      );
    });

    it('rejects an admin request without the CSRF token', async () => {
      const res = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Cookie', admin.headers.Cookie)
        .send({ name: 'X' });

      expectError(res, 403, 'CSRF_REJECTED');
    });
  });
});
