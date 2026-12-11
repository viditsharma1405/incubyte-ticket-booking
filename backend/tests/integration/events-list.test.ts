import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { DAY, NOW, createEvent, inFuture } from '../helpers/events.js';
import { expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => NOW } });

let user: Session;
const list = (session: Session = user) =>
  request(app).get('/api/events').set('Cookie', session.headers.Cookie);
const codes = (res: request.Response) =>
  (res.body as { data: { code: string }[] }).data.map((e) => e.code);

beforeEach(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'user@example.com' });
  user = await loginAs(app, 'user@example.com');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/events (FR-EVT-03)', () => {
  it('returns an empty list when there are no events (EC-LST-03)', async () => {
    const res = await list();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [] });
  });

  it('returns only upcoming events, soonest first (EC-LST-01)', async () => {
    await createEvent(prisma, { code: 'LATER', startsAt: inFuture(10 * DAY) });
    await createEvent(prisma, { code: 'PAST', startsAt: inFuture(-DAY) });
    await createEvent(prisma, { code: 'SOON', startsAt: inFuture(DAY) });

    expect(codes(await list())).toEqual(['SOON', 'LATER']);
  });

  it('excludes an event starting exactly now and includes one starting 1 ms later (EC-LST-02)', async () => {
    await createEvent(prisma, { code: 'NOW', startsAt: NOW });
    await createEvent(prisma, { code: 'NEXT-MS', startsAt: inFuture(1) });

    expect(codes(await list())).toEqual(['NEXT-MS']);
  });

  it('orders events with the same start time by name', async () => {
    const startsAt = inFuture(DAY);
    await createEvent(prisma, { code: 'BETA', name: 'Beta', startsAt });
    await createEvent(prisma, { code: 'ALPHA', name: 'Alpha', startsAt });

    expect(codes(await list())).toEqual(['ALPHA', 'BETA']);
  });

  it('includes sold-out events (EC-LST-04)', async () => {
    await createEvent(prisma, { code: 'SOLD-OUT', seatsAvailable: 0 });

    expect((await list()).body).toMatchObject({ data: [{ code: 'SOLD-OUT', seatsAvailable: 0 }] });
  });

  it('never returns deleted events (EC-EVT-26)', async () => {
    await createEvent(prisma, { code: 'DELETED', deletedAt: NOW });
    await createEvent(prisma, { code: 'ACTIVE' });

    expect(codes(await list())).toEqual(['ACTIVE']);
  });

  it('returns events in the public shape', async () => {
    const event = await createEvent(prisma, {
      code: 'ROCK',
      ticketPrice: '49.9',
      seatsAvailable: 7,
    });

    expect((await list()).body).toEqual({
      data: [
        {
          id: event.id,
          code: 'ROCK',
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
      ],
    });
  });

  it('is available to admins too', async () => {
    await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
    const admin = await loginAs(app, 'admin@example.com');

    expect((await list(admin)).status).toBe(200);
  });

  it('requires a session (EC-SRC-13, AMB-01)', async () => {
    expectError(await request(app).get('/api/events'), 401, 'UNAUTHENTICATED');
  });
});
