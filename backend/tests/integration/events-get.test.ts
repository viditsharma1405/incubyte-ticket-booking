import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { DAY, NOW, createEvent, inFuture } from '../helpers/events.js';
import { expectError } from '../helpers/http.js';

/** GET /api/events/:id: the event details page (Phase 7, ISS-04). */
const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => NOW } });
const MISSING_ID = '6f1c0f4e-3a52-4c55-9d5e-2b8a7c9d0e1f';

let user: Session;
let admin: Session;

const get = (id: string, session: Session = user) =>
  request(app).get(`/api/events/${id}`).set('Cookie', session.headers.Cookie);

beforeAll(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'user@example.com' });
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  user = await loginAs(app, 'user@example.com');
  admin = await loginAs(app, 'admin@example.com');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/events/:id', () => {
  it('returns an upcoming event in the Event shape, to any role', async () => {
    const event = await createEvent(prisma, {
      code: 'ROCK-1',
      ticketPrice: '49.90',
      seatsAvailable: 7,
    });

    for (const session of [user, admin]) {
      const res = await get(event.id, session);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        data: {
          id: event.id,
          code: 'ROCK-1',
          name: event.name,
          venueId: event.venueId,
          venue: 'City Arena',
          city: expect.any(String) as unknown,
          category: 'concert',
          startsAt: event.startsAt.toISOString(),
          ticketPrice: '49.90',
          seatsAvailable: 7,
          createdAt: event.createdAt.toISOString(),
          updatedAt: event.updatedAt.toISOString(),
        },
      });
    }
  });

  it('returns an event that has already started, so the page can say booking is closed', async () => {
    const past = await createEvent(prisma, { startsAt: inFuture(-DAY) });

    expect((await get(past.id)).body).toMatchObject({ data: { id: past.id } });
  });

  it('answers 404 for a deleted event (ADR-006)', async () => {
    const deleted = await createEvent(prisma, { deletedAt: NOW });

    expectError(await get(deleted.id), 404, 'EVENT_NOT_FOUND');
  });

  it('answers 404 for an unknown id', async () => {
    expectError(await get(MISSING_ID), 404, 'EVENT_NOT_FOUND');
  });

  it('answers 404 for a malformed id (ADR-013)', async () => {
    expectError(await get('nope'), 404, 'EVENT_NOT_FOUND');
  });

  it('still routes /search to the search endpoint', async () => {
    expect(
      (await request(app).get('/api/events/search').set('Cookie', user.headers.Cookie)).status,
    ).toBe(200);
  });

  it('rejects a request without a session with 401', async () => {
    const event = await createEvent(prisma);

    expectError(await request(app).get(`/api/events/${event.id}`), 401, 'UNAUTHENTICATED');
  });
});
