import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createPrismaClient } from '../../src/shared/db/prisma.js';
import { createSettableClock, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createConfirmedBooking, createEvent } from '../helpers/events.js';
import { expectError } from '../helpers/http.js';
import { assertTestDatabaseUrl } from '../helpers/test-database-guard.js';

/*
 * ISS-05: when the database is busy (a row lock held too long, or no free pool connection), the
 * API answers 503 SERVICE_UNAVAILABLE with Retry-After instead of an unexplained 500, and the
 * transaction is rolled back: no booking row, no seat change, no status change.
 */
const url = assertTestDatabaseUrl(process.env['DATABASE_URL']);
const prisma = createTestPrisma(); // test setup and the "other" session holding locks
const clock = createSettableClock(NOW);
const contended = createPrismaClient(url, {
  poolMax: 4,
  poolTimeoutMs: 1_000,
  lockTimeoutMs: 200,
  statementTimeoutMs: 2_000,
});
const tiny = createPrismaClient(url, {
  poolMax: 1,
  poolTimeoutMs: 200,
  lockTimeoutMs: 100,
  statementTimeoutMs: 1_000,
});
const app = createTestApp(contended, { clock });
const tinyApp = createTestApp(tiny, { clock });

let user: Session;
let admin: Session;
let userId: string;
let event: Awaited<ReturnType<typeof createEvent>>;

beforeEach(async () => {
  await resetDatabase(prisma);
  userId = (await createUser(prisma, { email: 'user@example.com' })).id;
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  user = await loginAs(app, 'user@example.com');
  admin = await loginAs(app, 'admin@example.com');
  event = await createEvent(prisma, { seatsAvailable: 10 });
});

afterAll(async () => {
  await Promise.all([prisma.$disconnect(), contended.$disconnect(), tiny.$disconnect()]);
});

/** Another session locks the event row (like a concurrent booking) for `seconds`. */
function holdEventLock(seconds: number) {
  let locked!: () => void;
  const isLocked = new Promise<void>((resolve) => (locked = resolve));
  const done = prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM events WHERE id = ${event.id}::uuid FOR UPDATE`;
      locked();
      await tx.$queryRaw`SELECT pg_sleep(${seconds})::text AS slept`;
    },
    { timeout: 10_000 },
  );
  return { isLocked, done };
}

const seats = async () =>
  (await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).seatsAvailable;

function expectBusy(response: request.Response) {
  expectError(response, 503, 'SERVICE_UNAVAILABLE');
  expect(response.headers['retry-after']).toBe('1');
}

describe('connection settings', () => {
  it('applies the lock and statement timeouts to every pooled connection', async () => {
    const [settings] = await contended.$queryRaw<{ lock: string; statement: string }[]>`
      SELECT current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement`;

    expect(settings).toEqual({ lock: '200ms', statement: '2s' });
  });
});

describe('a row lock held longer than DB_LOCK_TIMEOUT_MS', () => {
  it('booking answers 503 quickly and changes nothing; it succeeds once the lock is free', async () => {
    const lock = holdEventLock(1);
    await lock.isLocked;

    const started = Date.now();
    const response = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set(user.headers)
      .send({ tickets: 2 });
    const waited = Date.now() - started;
    await lock.done;

    expectBusy(response);
    expect(waited).toBeLessThan(900); // ended by lock_timeout, not by the 1 s holder
    await expect(seats()).resolves.toBe(10);
    await expect(prisma.booking.count()).resolves.toBe(0);

    const retry = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set(user.headers)
      .send({ tickets: 2 });
    expect(retry.status).toBe(201);
    await expect(seats()).resolves.toBe(8);
  });

  it('cancellation answers 503 and the booking stays confirmed with its seats', async () => {
    const booking = await createConfirmedBooking(prisma, { userId, eventId: event.id, tickets: 3 });
    const lock = holdEventLock(1);
    await lock.isLocked;

    const response = await request(app)
      .post(`/api/bookings/${booking.id}/cancel`)
      .set(user.headers)
      .send();
    await lock.done;

    expectBusy(response);
    await expect(
      prisma.booking.findUniqueOrThrow({ where: { id: booking.id } }),
    ).resolves.toMatchObject({ status: 'confirmed', cancelledAt: null });
    await expect(seats()).resolves.toBe(10);
  });

  it('an admin update (a plain conditional UPDATE) answers 503 and changes nothing', async () => {
    const lock = holdEventLock(1);
    await lock.isLocked;

    const response = await request(app)
      .put(`/api/events/${event.id}`)
      .set(admin.headers)
      .send({ name: 'Renamed' });
    await lock.done;

    expectBusy(response);
    await expect(
      prisma.event.findUniqueOrThrow({ where: { id: event.id } }),
    ).resolves.not.toMatchObject({ name: 'Renamed' });
  });

  it('add-seats answers 503 and the seats are unchanged', async () => {
    const lock = holdEventLock(1);
    await lock.isLocked;

    const response = await request(app)
      .post(`/api/events/${event.id}/add-seats`)
      .set(admin.headers)
      .send({ seats: 5 });
    await lock.done;

    expectBusy(response);
    await expect(seats()).resolves.toBe(10);
  });
});

describe('no free pool connection within DB_POOL_TIMEOUT_MS', () => {
  it('reads and bookings answer 503 while the pool is exhausted, and work afterwards', async () => {
    const session = await loginAs(tinyApp, 'user@example.com');
    let busy!: () => void;
    const holding = new Promise<void>((resolve) => (busy = resolve));
    const hold = tiny.$transaction(
      async (tx) => {
        busy();
        await tx.$queryRaw`SELECT pg_sleep(0.8)::text AS slept`;
      },
      { timeout: 5_000 },
    );
    await holding;

    const list = await request(tinyApp).get('/api/events').set(session.headers);
    const book = await request(tinyApp)
      .post(`/api/events/${event.id}/book`)
      .set(session.headers)
      .send({ tickets: 1 });
    await hold;

    expectBusy(list);
    expectBusy(book);
    await expect(seats()).resolves.toBe(10);
    await expect(prisma.booking.count()).resolves.toBe(0);
    expect((await request(tinyApp).get('/api/events').set(session.headers)).status).toBe(200);
  });
});
