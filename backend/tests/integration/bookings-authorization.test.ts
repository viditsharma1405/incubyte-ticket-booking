import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSettableClock, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createConfirmedBooking, createEvent } from '../helpers/events.js';
import { expectError } from '../helpers/http.js';

/*
 * FR-AUTH-03, testing-strategy 3.6: the three booking routes x every way a session can be
 * missing or wrong, plus CSRF on the two state-changing ones. Nothing may change.
 * Ownership (403 NOT_BOOKING_OWNER) is covered in bookings-cancel.test.ts.
 */
const prisma = createTestPrisma();
const clock = createSettableClock(NOW);
const app = createTestApp(prisma, { clock });

type Method = 'get' | 'post';
interface Route {
  method: Method;
  path: string;
  body?: object;
}

let eventId: string;
let bookingId: string;
let routes: Route[];
let owner: Session;
let deletedUser: Session;
let expired: Session;

const send = (route: Route, headers: Record<string, string>) =>
  request(app)[route.method](route.path).set(headers).send(route.body);

beforeAll(async () => {
  await resetDatabase(prisma);
  const ownerId = (await createUser(prisma, { email: 'owner@example.com' })).id;
  const gone = await createUser(prisma, { email: 'gone@example.com' });
  eventId = (await createEvent(prisma, { seatsAvailable: 8 })).id;
  bookingId = (await createConfirmedBooking(prisma, { userId: ownerId, eventId, tickets: 2 })).id;
  owner = await loginAs(app, 'owner@example.com');
  deletedUser = await loginAs(app, 'gone@example.com');
  await prisma.user.delete({ where: { id: gone.id } });
  clock.set(new Date(NOW.getTime() - 3600_000));
  expired = await loginAs(app, 'owner@example.com'); // expires exactly at NOW
  clock.set(NOW);

  routes = [
    { method: 'post', path: `/api/events/${eventId}/book`, body: { tickets: 1 } },
    { method: 'get', path: '/api/bookings/me' },
    { method: 'post', path: `/api/bookings/${bookingId}/cancel` },
  ];
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function expectNothingChanged() {
  await expect(prisma.booking.count()).resolves.toBe(1);
  await expect(
    prisma.booking.findUniqueOrThrow({ where: { id: bookingId } }),
  ).resolves.toMatchObject({
    status: 'confirmed',
  });
  await expect(prisma.event.findUniqueOrThrow({ where: { id: eventId } })).resolves.toMatchObject({
    seatsAvailable: 8,
  });
}

const forgedToken = () =>
  jwt.sign({ role: 'user' }, 'not-the-server-secret-not-the-server-secret', {
    subject: '3f0b1d9e-8a43-4c7e-9a52-1d2f6b7c8e90',
    jwtid: 'jti',
    expiresIn: 3600,
  });

describe.each([0, 1, 2])('booking route #%i', (index) => {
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

  it('requires the CSRF token on state-changing routes, even for the owner', async () => {
    if (route().method === 'get') return;

    expectError(await send(route(), { Cookie: owner.headers.Cookie }), 403, 'CSRF_REJECTED');
    await expectNothingChanged();
  });
});
