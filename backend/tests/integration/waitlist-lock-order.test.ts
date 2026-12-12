import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createSettableClock, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createConfirmedBooking, createEvent } from '../helpers/events.js';
import { createFakeSender, createTestWorker } from '../helpers/worker.js';

/*
 * Deterministic orderings of the waitlist races (ADR-024). The randomized races in
 * waitlist-concurrency.test.ts were measured to resolve one way almost always (join before
 * cancellation 60/60, expiry before booking 40/40), so each other ordering is forced here: a
 * separate connection holds the row lock, PostgreSQL is asked to confirm the real requests are
 * waiting on it (pg_stat_activity), and the lock is released. Row-lock waiters are granted in
 * queue order, so the request queued first runs first.
 */
const prisma = createTestPrisma();
const clock = createSettableClock(NOW);
const app = createTestApp(prisma, { clock });
const WINDOW_SECONDS = 30 * 60;

let ana: Session;
let anaId: string;
let benId: string;
let owner: Session;
let ownerId: string;

/** Holds `SELECT … FOR UPDATE` on one row in its own transaction (its own connection). */
async function holdRowLock(table: 'events' | 'notification_outbox', id: string) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let locked!: () => void;
  const isLocked = new Promise<void>((resolve) => (locked = resolve));
  const holder = prisma.$transaction(
    async (tx) => {
      if (table === 'events') {
        await tx.$queryRaw`SELECT id FROM events WHERE id = ${id}::uuid FOR UPDATE`;
      } else {
        await tx.$queryRaw`SELECT id FROM notification_outbox WHERE id = ${id}::uuid FOR UPDATE`;
      }
      locked();
      await released;
    },
    { timeout: 10_000 },
  );
  await isLocked;
  return async () => {
    release();
    await holder;
  };
}

/** Other backends of this database currently blocked on a lock. */
async function lockWaiters(): Promise<number> {
  const [row] = await prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE datname = current_database() AND wait_event_type = 'Lock'`;
  return row!.n;
}

/** Waits until `n` backends are blocked (well inside the 2 s lock_timeout). */
async function untilWaiting(n: number) {
  const deadline = Date.now() + 1500;
  while ((await lockWaiters()) < n) {
    if (Date.now() > deadline) throw new Error(`expected ${n} lock waiters`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

let eventId: string;
// then() starts the request at once (supertest sends lazily), so it can queue on the lock.
const join = () =>
  request(app)
    .post(`/api/events/${eventId}/waitlist`)
    .set(ana.headers)
    .then((res) => res);
const cancel = (bookingId: string) =>
  request(app)
    .post(`/api/bookings/${bookingId}/cancel`)
    .set(owner.headers)
    .then((res) => res);

beforeEach(async () => {
  await resetDatabase(prisma);
  clock.set(NOW);
  anaId = (await createUser(prisma, { email: 'ana@example.com' })).id;
  benId = (await createUser(prisma, { email: 'ben@example.com' })).id;
  ownerId = (await createUser(prisma, { email: 'owner@example.com' })).id;
  ana = await loginAs(app, 'ana@example.com');
  owner = await loginAs(app, 'owner@example.com');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('a join and a cancellation queued on the same event row (EC-WL-06)', () => {
  async function soldOut() {
    eventId = (await createEvent(prisma, { seatsAvailable: 0 })).id;
    return createConfirmedBooking(prisma, { userId: ownerId, eventId, tickets: 1 });
  }

  it('cancellation first: the join then sees the seat on sale and is refused', async () => {
    const booking = await soldOut();
    const release = await holdRowLock('events', eventId);

    const cancelled = cancel(booking.id);
    await untilWaiting(1);
    const joined = join();
    await untilWaiting(2);
    await release();

    expect((await cancelled).status).toBe(200);
    const res = await joined;
    expect(res.status).toBe(409);
    expect((res.body as { error: { code: string } }).error.code).toBe('SEATS_AVAILABLE');
    expect(await prisma.waitlistEntry.count()).toBe(0);
  });

  it('join first: the cancellation then wakes the queue and the joiner is notified', async () => {
    const booking = await soldOut();
    const release = await holdRowLock('events', eventId);

    const joined = join();
    await untilWaiting(1);
    const cancelled = cancel(booking.id);
    await untilWaiting(2);
    await release();

    expect((await joined).status).toBe(201);
    expect((await cancelled).status).toBe(200);
    await createTestWorker(prisma, { clock }).tick();
    const entry = await prisma.waitlistEntry.findFirstOrThrow({ where: { userId: anaId } });
    expect(entry.status).toBe('notified');
  });
});

describe('booking before expiry (EC-WL-21)', () => {
  it('a booking holding the event lock wins; the worker skips the event instead of waiting', async () => {
    eventId = (await createEvent(prisma, { seatsAvailable: 0 })).id;
    for (const userId of [anaId, benId]) {
      await prisma.waitlistEntry.create({ data: { eventId, userId, joinedAt: NOW } });
    }
    await prisma.event.update({ where: { id: eventId }, data: { seatsAvailable: 2 } });
    await prisma.waitlistWakeup.create({
      data: { eventId, requestedAt: NOW, reason: 'seats_added' },
    });
    const worker = createTestWorker(prisma, { clock });
    await worker.tick(); // ana notified
    clock.advanceSeconds(WINDOW_SECONDS); // her window has just ended

    const release = await holdRowLock('events', eventId);
    const booked = request(app)
      .post(`/api/events/${eventId}/book`)
      .set(ana.headers)
      .send({ tickets: 1 })
      .then((res) => res); // supertest sends only once then() is called
    await untilWaiting(1);
    // SKIP LOCKED: the tick finishes while the row is still locked, and changes nothing.
    await worker.tick();
    expect((await prisma.waitlistEntry.findFirstOrThrow({ where: { userId: anaId } })).status).toBe(
      'notified',
    );
    await release();

    expect((await booked).status).toBe(201);
    await worker.tick();
    const entries = await prisma.waitlistEntry.findMany({ orderBy: { seq: 'asc' } });
    expect(entries.map((e) => e.status)).toEqual(['booked', 'notified']);
    expect(await prisma.notificationOutbox.count()).toBe(2); // ana, then ben: once each
  });
});

describe('delivery skips a row another worker has locked', () => {
  it('sends nothing while the outbox row is locked, then sends it once', async () => {
    eventId = (await createEvent(prisma, { seatsAvailable: 0 })).id;
    await prisma.waitlistEntry.create({ data: { eventId, userId: anaId, joinedAt: NOW } });
    await prisma.event.update({ where: { id: eventId }, data: { seatsAvailable: 1 } });
    await prisma.waitlistWakeup.create({
      data: { eventId, requestedAt: NOW, reason: 'seats_added' },
    });
    const fake = createFakeSender();
    fake.willAnswer({ ok: false, retryable: true, code: 'rate_limited', httpStatus: 429 });
    const worker = createTestWorker(prisma, { clock, sender: fake.sender });
    await worker.tick(); // queued, first attempt failed, due again in about a minute
    clock.advanceSeconds(5 * 60);
    const row = await prisma.notificationOutbox.findFirstOrThrow();

    const release = await holdRowLock('notification_outbox', row.id);
    await worker.tick();
    expect(fake.sent).toHaveLength(1);
    await release();

    await worker.tick();
    expect(fake.sent).toHaveLength(2);
    expect(await prisma.notificationOutbox.findFirstOrThrow()).toMatchObject({
      status: 'sent',
      attempts: 2,
    });
  });
});
