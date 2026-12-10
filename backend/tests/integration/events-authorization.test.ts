import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSettableClock, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createEvent } from '../helpers/events.js';
import { expectError } from '../helpers/http.js';

/*
 * FR-AUTH-03/04, testing-strategy 3.6: every event route x every way a session can be
 * missing or wrong. Admin routes are also tried by a normal user, and every state-changing
 * route without the CSRF token. Nothing may change in any of these cases.
 */
const prisma = createTestPrisma();
const clock = createSettableClock(NOW);
const app = createTestApp(prisma, { clock });

type Method = 'get' | 'post' | 'put' | 'delete';
interface Route {
  method: Method;
  path: string;
  admin: boolean;
  body?: object;
}

let eventId: string;
let routes: Route[];
let admin: Session;
let user: Session;
let deletedUser: Session;
let expired: Session;

const send = (route: Route, headers: Record<string, string>) =>
  request(app)[route.method](route.path).set(headers).send(route.body);

beforeAll(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  await createUser(prisma, { email: 'user@example.com' });
  const gone = await createUser(prisma, { email: 'gone@example.com' });
  eventId = (await createEvent(prisma, { code: 'ROCK-2027', seatsAvailable: 10 })).id;
  admin = await loginAs(app, 'admin@example.com');
  user = await loginAs(app, 'user@example.com');
  deletedUser = await loginAs(app, 'gone@example.com');
  await prisma.user.delete({ where: { id: gone.id } });
  clock.set(new Date(NOW.getTime() - 3600_000));
  expired = await loginAs(app, 'user@example.com'); // issued an hour ago: expires exactly now
  clock.set(NOW);

  routes = [
    { method: 'get', path: '/api/events', admin: false },
    { method: 'get', path: '/api/events/search?name=rock', admin: false },
    {
      method: 'post',
      path: '/api/events',
      admin: true,
      body: {
        code: 'NEW-1',
        name: 'New',
        venue: 'Hall',
        category: 'concert',
        startsAt: '2027-06-01T10:00:00Z',
        ticketPrice: 1,
        seatsAvailable: 1,
      },
    },
    { method: 'put', path: `/api/events/${eventId}`, admin: true, body: { name: 'Changed' } },
    { method: 'delete', path: `/api/events/${eventId}`, admin: true },
    { method: 'post', path: `/api/events/${eventId}/add-seats`, admin: true, body: { seats: 5 } },
  ];
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function expectNothingChanged() {
  await expect(prisma.event.count()).resolves.toBe(1);
  await expect(prisma.event.findUniqueOrThrow({ where: { id: eventId } })).resolves.toMatchObject({
    name: expect.not.stringMatching('Changed') as unknown,
    seatsAvailable: 10,
    deletedAt: null,
  });
}

const forgedToken = () =>
  jwt.sign({ role: 'admin' }, 'not-the-server-secret-not-the-server-secret', {
    subject: '3f0b1d9e-8a43-4c7e-9a52-1d2f6b7c8e90',
    jwtid: 'jti',
    expiresIn: 3600,
  });

describe.each([0, 1, 2, 3, 4, 5])('event route #%i', (index) => {
  const route = () => routes[index] as Route;

  it.each([
    ['no session cookie', () => ({})],
    ['a session cookie that is not a JWT', () => ({ Cookie: 'tb_session=garbage' })],
    ['a token signed with another secret', () => ({ Cookie: `tb_session=${forgedToken()}` })],
    ['an expired session', () => expired.headers],
    ['the session of a deleted user', () => deletedUser.headers],
  ])('answers 401 UNAUTHENTICATED for %s', async (_case, headers) => {
    expectError(await send(route(), headers()), 401, 'UNAUTHENTICATED');
    await expectNothingChanged();
  });

  it('answers 403 FORBIDDEN to a normal user on admin routes, and 200 otherwise', async () => {
    const res = await send(route(), user.headers);

    if (route().admin) {
      expectError(res, 403, 'FORBIDDEN');
      await expectNothingChanged();
    } else {
      expect(res.status).toBe(200);
    }
  });

  it('requires the CSRF token on state-changing routes, even for an admin', async () => {
    if (route().method === 'get') return;

    expectError(await send(route(), { Cookie: admin.headers.Cookie }), 403, 'CSRF_REJECTED');
    await expectNothingChanged();
  });
});
