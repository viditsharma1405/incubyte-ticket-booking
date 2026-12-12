import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createSettableClock, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createConfirmedBooking, createEvent } from '../helpers/events.js';
import { createFakeSender, createTestWorker } from '../helpers/worker.js';

/*
 * Races against real PostgreSQL row locks (ADR-024 lock order event -> booking -> entry ->
 * wake-up/outbox; the worker locks events with SKIP LOCKED). Every request must still succeed
 * or fail with a business error, never a deadlock or a 500.
 */
const prisma = createTestPrisma();
const clock = createSettableClock(NOW);
const app = createTestApp(prisma, { clock });
const CUSTOMERS = 12;
const WINDOW_SECONDS = 30 * 60;

let customers: Session[];
let customerIds: string[];
let seller: Session;
let sellerId: string;
let admin: Session;

const join = (eventId: string, session: Session) =>
  request(app).post(`/api/events/${eventId}/waitlist`).set(session.headers);
const notified = (eventId: string) =>
  prisma.waitlistEntry.findMany({ where: { eventId, status: 'notified' } });
const statusCodes = (responses: { status: number }[]) =>
  responses.map((res) => res.status).sort((a, b) => a - b);

beforeEach(async () => {
  await resetDatabase(prisma);
  clock.set(NOW);
  customerIds = [];
  for (let i = 0; i < CUSTOMERS; i += 1) {
    customerIds.push((await createUser(prisma, { email: `fan${i}@example.com` })).id);
  }
  customers = await Promise.all(customerIds.map((_, i) => loginAs(app, `fan${i}@example.com`)));
  sellerId = (await createUser(prisma, { email: 'seller@example.com' })).id;
  seller = await loginAs(app, 'seller@example.com');
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  admin = await loginAs(app, 'admin@example.com');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('joining in parallel (EC-WL-05)', () => {
  it('ten joins by one customer: exactly one entry', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 0 });

    const responses = await Promise.all(
      Array.from({ length: 10 }, () => join(event.id, customers[0]!)),
    );

    expect(statusCodes(responses)).toEqual([201, ...Array<number>(9).fill(409)]);
    for (const res of responses.filter((r) => r.status === 409)) {
      expect((res.body as { error: { code: string } }).error.code).toBe('ALREADY_ON_WAITLIST');
    }
    expect(await prisma.waitlistEntry.count()).toBe(1);
  });

  it('many customers at once get distinct places, 1..n', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 0 });

    const responses = await Promise.all(customers.map((session) => join(event.id, session)));

    expect(responses.every((res) => res.status === 201)).toBe(true);
    const positions = responses
      .map((res) => (res.body as { data: { position: number } }).data.position)
      .sort((a, b) => a - b);
    expect(positions).toEqual(Array.from({ length: CUSTOMERS }, (_, i) => i + 1));
  });
});

// Measured (2026-12-13, 60 rounds): the join won every time, so the SEATS_AVAILABLE branch is
// forced deterministically in waitlist-lock-order.test.ts.
describe('a join racing a cancellation (EC-WL-06)', () => {
  it('either the join is refused (seats on sale) or the joiner is not missed', async () => {
    const worker = createTestWorker(prisma, { clock });
    for (let round = 0; round < 8; round += 1) {
      await resetDatabase(prisma);
      const ids = [
        (await createUser(prisma, { email: 'joiner@example.com' })).id,
        (await createUser(prisma, { email: 'owner@example.com' })).id,
      ];
      const joiner = await loginAs(app, 'joiner@example.com');
      const owner = await loginAs(app, 'owner@example.com');
      const event = await createEvent(prisma, { seatsAvailable: 0 });
      const booking = await createConfirmedBooking(prisma, {
        userId: ids[1]!,
        eventId: event.id,
        tickets: 1,
      });

      const [joined, cancelled] = await Promise.all([
        join(event.id, joiner),
        request(app).post(`/api/bookings/${booking.id}/cancel`).set(owner.headers),
      ]);
      expect(cancelled.status).toBe(200);

      if (joined.status === 201) {
        // Joined before the seats came back: the cancellation's wake-up finds them.
        await worker.tick();
        expect((await notified(event.id)).map((e) => e.userId)).toEqual([ids[0]]);
      } else {
        expect(joined.status).toBe(409);
        expect((joined.body as { error: { code: string } }).error.code).toBe('SEATS_AVAILABLE');
      }
    }
  });
});

describe('workers racing each other and the API', () => {
  it('cancellations, add-seats and four workers at once: one window, one email each', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 0 });
    const bookings = await Promise.all(
      [1, 2, 3].map(() =>
        createConfirmedBooking(prisma, { userId: sellerId, eventId: event.id, tickets: 1 }),
      ),
    );
    for (const session of customers.slice(0, 6)) {
      expect((await join(event.id, session)).status).toBe(201);
    }
    const fake = createFakeSender();
    const workers = Array.from({ length: 4 }, () =>
      createTestWorker(prisma, { clock, sender: fake.sender }),
    );

    const responses = await Promise.all([
      ...bookings.map((b) => request(app).post(`/api/bookings/${b.id}/cancel`).set(seller.headers)),
      request(app).post(`/api/events/${event.id}/add-seats`).set(admin.headers).send({ seats: 2 }),
      ...workers.map((w) => w.tick()),
      ...workers.map((w) => w.tick()),
    ]);
    for (const w of workers) await w.tick();

    for (const res of responses.slice(0, 4) as { status: number }[]) {
      expect(res.status).toBe(200);
    }
    const open = await notified(event.id);
    expect(open.map((e) => e.userId)).toEqual([customerIds[0]]);
    expect(await prisma.notificationOutbox.count()).toBe(1);
    expect(fake.sent).toHaveLength(1);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).seatsAvailable).toBe(
      5,
    );
    expect(await prisma.waitlistWakeup.count()).toBe(0);
  });

  it('expiry racing in several workers moves the queue on exactly once', async () => {
    // Sold out while they join (joining needs a sold-out event), then 1 seat(s) come back.
    const event = await createEvent(prisma, { seatsAvailable: 0 });
    for (const session of customers.slice(0, 3)) {
      expect((await join(event.id, session)).status).toBe(201);
    }
    await prisma.event.update({ where: { id: event.id }, data: { seatsAvailable: 1 } });
    await prisma.waitlistWakeup.create({
      data: { eventId: event.id, requestedAt: NOW, reason: 'seats_added' },
    });
    const fake = createFakeSender();
    const workers = Array.from({ length: 4 }, () =>
      createTestWorker(prisma, { clock, sender: fake.sender }),
    );
    await workers[0]!.tick();

    clock.advanceSeconds(WINDOW_SECONDS);
    await Promise.all(workers.map((w) => w.tick()));
    for (const w of workers) await w.tick();

    const entries = await prisma.waitlistEntry.findMany({ orderBy: { seq: 'asc' } });
    expect(entries.map((e) => e.status)).toEqual(['expired', 'notified', 'waiting']);
    expect(fake.sent.map((s) => s.message.to)).toEqual(['fan0@example.com', 'fan1@example.com']);
  });
});

// Measured (2026-12-13, 40 rounds): the worker expired the entry first every time; the
// booking-first ordering is forced in waitlist-lock-order.test.ts.
describe('booking racing expiry (EC-WL-21)', () => {
  it('both succeed; the entry ends booked or expired, never both, and the queue moves once', async () => {
    // Sold out while they join (joining needs a sold-out event), then 2 seat(s) come back.
    const event = await createEvent(prisma, { seatsAvailable: 0 });
    for (const session of customers.slice(0, 3)) {
      expect((await join(event.id, session)).status).toBe(201);
    }
    await prisma.event.update({ where: { id: event.id }, data: { seatsAvailable: 2 } });
    await prisma.waitlistWakeup.create({
      data: { eventId: event.id, requestedAt: NOW, reason: 'seats_added' },
    });
    const worker = createTestWorker(prisma, { clock });
    await worker.tick();

    clock.advanceSeconds(WINDOW_SECONDS);
    const [booked] = await Promise.all([
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set(customers[0]!.headers)
        .send({ tickets: 1 }),
      worker.tick(),
    ]);
    await worker.tick();

    expect(booked.status).toBe(201);
    const entries = await prisma.waitlistEntry.findMany({ orderBy: { seq: 'asc' } });
    expect(['booked', 'expired']).toContain(entries[0]!.status);
    expect(entries.slice(1).map((e) => e.status)).toEqual(['notified', 'waiting']);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).seatsAvailable).toBe(
      1,
    );
  });
});
