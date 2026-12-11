import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { DAY, NOW, createConfirmedBooking, createEvent, inFuture } from '../helpers/events.js';
import { expectError } from '../helpers/http.js';
import { listedVenue } from '../helpers/venues.js';

const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => NOW } });
const MISSING_ID = '6f1c0f4e-3a52-4c55-9d5e-2b8a7c9d0e1f';

let admin: Session;
let user: Session;
let event: Awaited<ReturnType<typeof createEvent>>;
const remove = (id: string, session: Session = admin) =>
  request(app).delete(`/api/events/${id}`).set(session.headers);
const reload = () => prisma.event.findUniqueOrThrow({ where: { id: event.id } });

beforeEach(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  await createUser(prisma, { email: 'user@example.com' });
  admin = await loginAs(app, 'admin@example.com');
  user = await loginAs(app, 'user@example.com');
  event = await createEvent(prisma, { code: 'ROCK-2027', seatsAvailable: 98 });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('DELETE /api/events/:id (FR-EVT-06, ADR-006)', () => {
  it('soft-deletes the event: 204, the row stays with deletedAt set', async () => {
    const res = await remove(event.id);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(await reload()).toMatchObject({ deletedAt: NOW, code: 'ROCK-2027', seatsAvailable: 98 });
  });

  it('removes the event from the list and from search (EC-EVT-26)', async () => {
    await remove(event.id);

    const list = await request(app).get('/api/events').set('Cookie', user.headers.Cookie);
    const search = await request(app)
      .get('/api/events/search')
      .query({ name: event.name })
      .set('Cookie', user.headers.Cookie);
    expect([list.body, search.body]).toEqual([{ data: [] }, { data: [] }]);
  });

  it('keeps confirmed bookings confirmed and untouched (EC-EVT-22)', async () => {
    const buyer = await prisma.user.findUniqueOrThrow({ where: { email: 'user@example.com' } });
    const booking = await createConfirmedBooking(prisma, {
      userId: buyer.id,
      eventId: event.id,
      tickets: 2,
    });

    await remove(event.id);

    expect(await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).toEqual(booking);
  });

  it('keeps the code reserved: a new event cannot reuse it (EC-EVT-27)', async () => {
    await remove(event.id);

    const res = await request(app)
      .post('/api/events')
      .set(admin.headers)
      .send({
        code: 'ROCK-2027',
        name: 'Rock Night Again',
        venueId: (await listedVenue(prisma, 'Eden Gardens', 'Kolkata')).id,
        category: 'concert',
        startsAt: inFuture(5 * DAY).toISOString(),
        ticketPrice: 10,
        seatsAvailable: 10,
      });

    expectError(res, 409, 'EVENT_CODE_TAKEN');
  });

  it('allows deleting a past event', async () => {
    const past = await createEvent(prisma, { startsAt: inFuture(-DAY) });

    expect((await remove(past.id)).status).toBe(204);
  });

  it('answers 404 when deleting the same event twice (EC-EVT-24)', async () => {
    await remove(event.id);

    expectError(await remove(event.id), 404, 'EVENT_NOT_FOUND');
    expect((await reload()).deletedAt).toEqual(NOW);
  });

  it('answers 404 for an unknown id (EC-EVT-21)', async () => {
    expectError(await remove(MISSING_ID), 404, 'EVENT_NOT_FOUND');
  });

  it('answers 404 for a malformed id (ADR-013)', async () => {
    expectError(await remove('42'), 404, 'EVENT_NOT_FOUND');
  });

  it('makes the event impossible to update afterwards (EC-EVT-25)', async () => {
    await remove(event.id);

    const res = await request(app)
      .put(`/api/events/${event.id}`)
      .set(admin.headers)
      .send({ name: 'X' });

    expectError(res, 404, 'EVENT_NOT_FOUND');
  });

  describe('authorization', () => {
    it('rejects a normal user with 403 and keeps the event (EC-EVT-13)', async () => {
      expectError(await remove(event.id, user), 403, 'FORBIDDEN');
      expect((await reload()).deletedAt).toBeNull();
    });

    it('rejects a request without a session with 401', async () => {
      expectError(await request(app).delete(`/api/events/${event.id}`), 401, 'UNAUTHENTICATED');
    });

    it('rejects an admin request without the CSRF token', async () => {
      const res = await request(app)
        .delete(`/api/events/${event.id}`)
        .set('Cookie', admin.headers.Cookie);

      expectError(res, 403, 'CSRF_REJECTED');
      expect((await reload()).deletedAt).toBeNull();
    });
  });
});
