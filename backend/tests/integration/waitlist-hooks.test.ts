import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createBookingsRepository,
  createBookingsService,
} from '../../src/modules/bookings/index.js';
import { createInventoryRepository } from '../../src/modules/inventory/index.js';
import { createWaitlistHooks, createWaitlistRepository } from '../../src/modules/waitlist/index.js';
import { createSettableClock, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createConfirmedBooking, createEvent, inFuture } from '../helpers/events.js';
import { expectError } from '../helpers/http.js';

/*
 * Booking, cancellation and add-seats record a durable wake-up for the waitlist inside their
 * own transaction (BR-25, ADR-024); a booking resolves the booker's active entry (AMB-31).
 * Nothing here notifies anyone: the worker does that later. A rollback leaves no trace.
 */
const prisma = createTestPrisma();
const clock = createSettableClock(NOW);
const app = createTestApp(prisma, { clock });
const MINUTE = 60_000;

let ana: Session;
let ben: Session;
let admin: Session;
let anaId: string;
let benId: string;

const book = (eventId: string, tickets: number, session: Session = ana) =>
  request(app).post(`/api/events/${eventId}/book`).set(session.headers).send({ tickets });
const cancel = (bookingId: string, session: Session = ana) =>
  request(app).post(`/api/bookings/${bookingId}/cancel`).set(session.headers);
const addSeats = (eventId: string, seats: number) =>
  request(app).post(`/api/events/${eventId}/add-seats`).set(admin.headers).send({ seats });
const wakeups = () =>
  prisma.waitlistWakeup.findMany({ select: { eventId: true, reason: true, requestedAt: true } });
const entry = (id: string) => prisma.waitlistEntry.findUniqueOrThrow({ where: { id } });

async function waitingEntry(eventId: string, userId: string) {
  return prisma.waitlistEntry.create({ data: { eventId, userId, joinedAt: NOW } });
}
async function notifiedEntry(eventId: string, userId: string) {
  return prisma.waitlistEntry.create({
    data: {
      eventId,
      userId,
      joinedAt: NOW,
      status: 'notified',
      notifiedAt: NOW,
      notificationExpiresAt: new Date(NOW.getTime() + 30 * MINUTE),
    },
  });
}

beforeEach(async () => {
  await resetDatabase(prisma);
  clock.set(NOW);
  anaId = (await createUser(prisma, { email: 'ana@example.com' })).id;
  benId = (await createUser(prisma, { email: 'ben@example.com' })).id;
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  ana = await loginAs(app, 'ana@example.com');
  ben = await loginAs(app, 'ben@example.com');
  admin = await loginAs(app, 'admin@example.com');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('cancellation (BR-25)', () => {
  it('records one wake-up for the event, however many tickets come back', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 0 });
    const first = await createConfirmedBooking(prisma, {
      userId: anaId,
      eventId: event.id,
      tickets: 3,
    });
    const second = await createConfirmedBooking(prisma, {
      userId: anaId,
      eventId: event.id,
      tickets: 1,
    });

    expect((await cancel(first.id)).status).toBe(200);
    clock.advanceSeconds(5);
    expect((await cancel(second.id)).status).toBe(200);

    // Repeated signals merge: one row, holding the earliest request.
    expect(await wakeups()).toEqual([
      { eventId: event.id, reason: 'seats_released', requestedAt: NOW },
    ]);
  });

  it('records nothing for a refused cancellation', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 0 });
    const booking = await createConfirmedBooking(prisma, {
      userId: anaId,
      eventId: event.id,
      tickets: 1,
    });
    expectError(await cancel(booking.id, ben), 403, 'NOT_BOOKING_OWNER');
    expect(await wakeups()).toEqual([]);
  });
});

describe('admin add-seats (decision 2)', () => {
  it('records a wake-up in the same transaction as the seat increase', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 0 });

    expect((await addSeats(event.id, 5)).status).toBe(200);
    expect((await addSeats(event.id, 5)).status).toBe(200);

    expect(await wakeups()).toEqual([
      { eventId: event.id, reason: 'seats_added', requestedAt: NOW },
    ]);
  });

  it('records nothing when add-seats is refused', async () => {
    const started = await createEvent(prisma, { seatsAvailable: 0, startsAt: NOW });
    expectError(await addSeats(started.id, 5), 409, 'EVENT_STARTED');
    expect(await wakeups()).toEqual([]);
  });
});

describe('booking (AMB-31)', () => {
  it('marks a waiting customer’s entry booked, without a wake-up', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 2 });
    const mine = await waitingEntry(event.id, anaId);
    clock.advanceSeconds(30);

    expect((await book(event.id, 1)).status).toBe(201);

    expect(await entry(mine.id)).toMatchObject({
      status: 'booked',
      resolvedAt: new Date(NOW.getTime() + 30_000),
    });
    expect(await wakeups()).toEqual([]);
  });

  it('marks a notified customer’s entry booked and records a wake-up for the next one', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 3 });
    const mine = await notifiedEntry(event.id, anaId);

    expect((await book(event.id, 1)).status).toBe(201);

    expect(await entry(mine.id)).toMatchObject({
      status: 'booked',
      notifiedAt: NOW,
      resolvedAt: NOW,
    });
    expect(await wakeups()).toEqual([
      { eventId: event.id, reason: 'notified_user_booked', requestedAt: NOW },
    ]);
  });

  it('leaves other people’s entries and other events alone', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 5 });
    const other = await createEvent(prisma, { seatsAvailable: 0 });
    const bens = await notifiedEntry(event.id, benId);
    const anasOther = await waitingEntry(other.id, anaId);

    expect((await book(event.id, 1)).status).toBe(201);

    expect((await entry(bens.id)).status).toBe('notified');
    expect((await entry(anasOther.id)).status).toBe('waiting');
    expect(await wakeups()).toEqual([]);
  });

  it('changes nothing when the booking is refused (EC-WL-20)', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 1 });
    const mine = await notifiedEntry(event.id, anaId);

    expectError(await book(event.id, 2), 409, 'INSUFFICIENT_SEATS');

    expect((await entry(mine.id)).status).toBe('notified');
    expect(await wakeups()).toEqual([]);
  });
});

describe('rollback (BR-26)', () => {
  const failure = new Error('connection terminated unexpectedly');
  const hooks = createWaitlistHooks({ waitlist: createWaitlistRepository(prisma) });

  it('a cancellation that fails after its hook leaves no wake-up and no change', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 0, startsAt: inFuture(MINUTE) });
    const booking = await createConfirmedBooking(prisma, {
      userId: anaId,
      eventId: event.id,
      tickets: 2,
    });
    const service = createBookingsService({
      db: prisma,
      bookings: createBookingsRepository(prisma),
      inventory: createInventoryRepository(),
      clock,
      hooks: {
        ...hooks,
        afterCancelled: async (tx, cancelled, now) => {
          await hooks.afterCancelled(tx, cancelled, now);
          throw failure;
        },
      },
    });

    await expect(service.cancel(anaId, booking.id)).rejects.toBe(failure);

    expect(await wakeups()).toEqual([]);
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe(
      'confirmed',
    );
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).seatsAvailable).toBe(
      0,
    );
  });

  it('a booking that fails after its hook leaves the entry notified and no wake-up', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 4 });
    const mine = await notifiedEntry(event.id, anaId);
    const service = createBookingsService({
      db: prisma,
      bookings: createBookingsRepository(prisma),
      inventory: createInventoryRepository(),
      clock,
      hooks: {
        ...hooks,
        afterBooked: async (tx, booked, now) => {
          await hooks.afterBooked(tx, booked, now);
          throw failure;
        },
      },
    });

    await expect(service.book(anaId, event.id, 1)).rejects.toBe(failure);

    expect((await entry(mine.id)).status).toBe('notified');
    expect(await wakeups()).toEqual([]);
    expect(await prisma.booking.count()).toBe(0);
  });
});
