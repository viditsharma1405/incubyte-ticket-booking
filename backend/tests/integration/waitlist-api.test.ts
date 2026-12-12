import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createSettableClock, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createEvent, inFuture } from '../helpers/events.js';
import { expectError } from '../helpers/http.js';

/*
 * Waitlist API, endpoints 18-20 (FR-WL-01, FR-WL-02, EC-WL-01...14; docs/api-design.md 7c).
 * Admins may join, view and leave (AMB-36) but are never notification-eligible and have no
 * queue position. Joining never changes seats (BR-23).
 */
const prisma = createTestPrisma();
const clock = createSettableClock(NOW);
const app = createTestApp(prisma, { clock, config: { WAITLIST_MAX_ACTIVE_PER_USER: '3' } });
const MISSING_ID = '6f1c0f4e-3a52-4c55-9d5e-2b8a7c9d0e1f';
const MINUTE = 60_000;

let ana: Session;
let ben: Session;
let admin: Session;
let soldOut: Awaited<ReturnType<typeof createEvent>>;

interface Entry {
  id: string;
  status: string;
  position: number | null;
  notificationEligible: boolean;
  joinedAt: string;
  notifiedAt: string | null;
  notificationExpiresAt: string | null;
  event: { id: string; code: string; removed: boolean };
}

const join = (eventId: string, session: Session = ana, body: object = {}) =>
  request(app).post(`/api/events/${eventId}/waitlist`).set(session.headers).send(body);
const mine = async (session: Session = ana) => {
  const res = await request(app).get('/api/waitlist/me').set(session.headers);
  expect(res.status).toBe(200);
  return (res.body as { data: Entry[] }).data;
};
const leave = (id: string, session: Session = ana) =>
  request(app).delete(`/api/waitlist/${id}`).set(session.headers);
const entryOf = (res: request.Response) => (res.body as { data: Entry }).data;
const seats = async (eventId = soldOut.id) =>
  (await prisma.event.findUniqueOrThrow({ where: { id: eventId } })).seatsAvailable;

beforeEach(async () => {
  await resetDatabase(prisma);
  clock.set(NOW);
  await createUser(prisma, { email: 'ana@example.com' });
  await createUser(prisma, { email: 'ben@example.com' });
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  ana = await loginAs(app, 'ana@example.com');
  ben = await loginAs(app, 'ben@example.com');
  admin = await loginAs(app, 'admin@example.com');
  soldOut = await createEvent(prisma, { code: 'GIG', seatsAvailable: 0 });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /api/events/:id/waitlist (FR-WL-01)', () => {
  it('lets a customer join a sold-out event: 201 waiting, first in line (EC-WL-01)', async () => {
    const res = await join(soldOut.id);

    expect(res.status).toBe(201);
    expect(entryOf(res)).toEqual({
      id: expect.any(String) as string,
      status: 'waiting',
      position: 1,
      notificationEligible: true,
      joinedAt: NOW.toISOString(),
      notifiedAt: null,
      notificationExpiresAt: null,
      event: {
        id: soldOut.id,
        code: 'GIG',
        name: soldOut.name,
        venue: 'City Arena',
        city: expect.any(String) as string,
        category: 'concert',
        startsAt: soldOut.startsAt.toISOString(),
        removed: false,
      },
    });
    await expect(seats()).resolves.toBe(0);
  });

  it('lets an admin join, without a position or notification eligibility (AMB-36)', async () => {
    const res = await join(soldOut.id, admin);

    expect(res.status).toBe(201);
    expect(entryOf(res)).toMatchObject({
      status: 'waiting',
      position: null,
      notificationEligible: false,
    });
  });

  it('counts only customers ahead in a customer position', async () => {
    await join(soldOut.id, admin);
    await join(soldOut.id, ana);
    const res = await join(soldOut.id, ben);

    expect(entryOf(res).position).toBe(2);
  });

  it('ignores the request body', async () => {
    const res = await join(soldOut.id, ana, { status: 'notified', position: 0 });
    expect(entryOf(res)).toMatchObject({ status: 'waiting', position: 1 });
  });

  it('refuses while seats are available, for customers and admins alike (EC-WL-02)', async () => {
    const open = await createEvent(prisma, { seatsAvailable: 2 });
    for (const session of [ana, admin]) {
      const error = expectError(await join(open.id, session), 409, 'SEATS_AVAILABLE');
      expect(error.message).toBe("This event isn't sold out, so there's no waitlist right now.");
    }
    expect(await prisma.waitlistEntry.count()).toBe(0);
  });

  it('refuses a started event (EC-WL-03)', async () => {
    const started = await createEvent(prisma, { seatsAvailable: 0, startsAt: NOW });
    expectError(await join(started.id), 409, 'EVENT_STARTED');
  });

  it('returns 404 for removed, unknown and malformed events (EC-WL-04)', async () => {
    const removed = await createEvent(prisma, { seatsAvailable: 0, deletedAt: NOW });
    for (const id of [removed.id, MISSING_ID, 'not-a-uuid']) {
      expectError(await join(id), 404, 'EVENT_NOT_FOUND');
    }
  });

  it('refuses a second active entry for the same event (EC-WL-05)', async () => {
    await join(soldOut.id);
    expectError(await join(soldOut.id), 409, 'ALREADY_ON_WAITLIST');
    expect(await prisma.waitlistEntry.count()).toBe(1);
  });

  it('limits active entries per account (EC-WL-06)', async () => {
    for (let i = 0; i < 3; i += 1) {
      const event = await createEvent(prisma, { seatsAvailable: 0 });
      expect((await join(event.id)).status).toBe(201);
    }
    expectError(await join(soldOut.id), 409, 'WAITLIST_LIMIT_EXCEEDED');
    // Other accounts are not affected.
    expect((await join(soldOut.id, ben)).status).toBe(201);
  });

  it('puts a rejoining account at the back with a new entry (EC-WL-08, AMB-30)', async () => {
    const first = entryOf(await join(soldOut.id));
    await join(soldOut.id, ben);
    expect((await leave(first.id)).status).toBe(204);

    const again = await join(soldOut.id);

    expect(again.status).toBe(201);
    expect(entryOf(again).id).not.toBe(first.id);
    expect(entryOf(again).position).toBe(2);
  });

  it('requires a session and a CSRF token (EC-WL-07)', async () => {
    expectError(
      await request(app).post(`/api/events/${soldOut.id}/waitlist`),
      401,
      'UNAUTHENTICATED',
    );
    expectError(
      await request(app)
        .post(`/api/events/${soldOut.id}/waitlist`)
        .set('Cookie', ana.headers.Cookie),
      403,
      'CSRF_REJECTED',
    );
    expect(await prisma.waitlistEntry.count()).toBe(0);
  });
});

describe('GET /api/waitlist/me (FR-WL-02)', () => {
  it('lists only the caller’s entries, newest first, final ones included (EC-WL-09)', async () => {
    const later = await createEvent(prisma, { code: 'LATER', seatsAvailable: 0 });
    const first = entryOf(await join(soldOut.id));
    await leave(first.id);
    clock.advanceSeconds(60);
    await join(later.id);
    await join(soldOut.id, ben);

    const list = await mine();

    expect(list.map((entry) => [entry.event.code, entry.status])).toEqual([
      ['LATER', 'waiting'],
      ['GIG', 'left'],
    ]);
    expect(list[1]!.position).toBeNull();
  });

  it('shows admins no position and no notification eligibility (EC-WL-10)', async () => {
    await join(soldOut.id, admin);
    expect(await mine(admin)).toMatchObject([
      { status: 'waiting', position: null, notificationEligible: false },
    ]);
  });

  it('marks entries of removed events', async () => {
    await join(soldOut.id);
    await prisma.event.update({ where: { id: soldOut.id }, data: { deletedAt: NOW } });
    expect((await mine())[0]!.event.removed).toBe(true);
  });

  it('requires a session', async () => {
    expectError(await request(app).get('/api/waitlist/me'), 401, 'UNAUTHENTICATED');
  });
});

describe('DELETE /api/waitlist/:id (FR-WL-02)', () => {
  it('leaves an active entry: 204, entry left (EC-WL-11)', async () => {
    const entry = entryOf(await join(soldOut.id));

    const res = await leave(entry.id);

    expect(res.status).toBe(204);
    expect(res.body).toEqual({});
    expect(await mine()).toMatchObject([{ id: entry.id, status: 'left' }]);
  });

  it('lets an admin leave their own entry (AMB-36)', async () => {
    const entry = entryOf(await join(soldOut.id, admin));
    expect((await leave(entry.id, admin)).status).toBe(204);
  });

  it('refuses to leave twice (EC-WL-12)', async () => {
    const entry = entryOf(await join(soldOut.id));
    await leave(entry.id);
    expectError(await leave(entry.id), 409, 'WAITLIST_ENTRY_NOT_ACTIVE');
  });

  it('refuses another account’s entry, admins included (EC-WL-13)', async () => {
    const entry = entryOf(await join(soldOut.id, admin));
    expectError(await leave(entry.id, ana), 403, 'NOT_WAITLIST_OWNER');
    const anas = entryOf(await join(soldOut.id, ana));
    expectError(await leave(anas.id, admin), 403, 'NOT_WAITLIST_OWNER');
    expect((await mine(admin))[0]!.status).toBe('waiting');
  });

  it('returns 404 for unknown and malformed ids', async () => {
    expectError(await leave(MISSING_ID), 404, 'WAITLIST_ENTRY_NOT_FOUND');
    expectError(await leave('nope'), 404, 'WAITLIST_ENTRY_NOT_FOUND');
  });

  it('requires a CSRF token', async () => {
    const entry = entryOf(await join(soldOut.id));
    expectError(
      await request(app).delete(`/api/waitlist/${entry.id}`).set('Cookie', ana.headers.Cookie),
      403,
      'CSRF_REJECTED',
    );
    expect((await mine())[0]!.status).toBe('waiting');
  });

  it('can still leave after the event started', async () => {
    const soon = await createEvent(prisma, { seatsAvailable: 0, startsAt: inFuture(10 * MINUTE) });
    const entry = entryOf(await join(soon.id));
    clock.advanceSeconds(20 * 60); // the 1 h session is still valid
    // The entry is still active until the worker closes it, so the owner may leave it.
    expect((await leave(entry.id)).status).toBe(204);
  });
});

describe('admins still cannot book (AMB-18 unchanged)', () => {
  it('an admin on a waitlist gets 403 when trying to book, and seats do not change', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 0 });
    await join(event.id, admin);
    await prisma.event.update({ where: { id: event.id }, data: { seatsAvailable: 2 } });

    const res = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set(admin.headers)
      .send({ tickets: 1 });

    expectError(res, 403, 'FORBIDDEN');
    await expect(seats(event.id)).resolves.toBe(2);
  });
});
