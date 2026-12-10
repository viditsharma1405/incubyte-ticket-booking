import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createBookingsRepository,
  createBookingsService,
} from '../../src/modules/bookings/index.js';
import { createInventoryRepository } from '../../src/modules/inventory/index.js';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs } from '../helpers/auth.js';
import { createConfirmedBooking, createEvent, NOW } from '../helpers/events.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { expectError } from '../helpers/http.js';

/*
 * A failure part-way through a transaction must undo everything (EC-BKG-19, EC-CAN-10). The
 * real repositories run against PostgreSQL; one step is wrapped to fail after the earlier
 * writes of the same transaction have already happened.
 */
const prisma = createTestPrisma();
const clock = { now: () => NOW };
const failure = new Error(
  'connection terminated unexpectedly (host 10.0.0.5, relation "bookings")',
);
const realBookings = createBookingsRepository(prisma);
const realInventory = createInventoryRepository();

let userId: string;
let event: Awaited<ReturnType<typeof createEvent>>;
const seats = async () =>
  (await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).seatsAvailable;

beforeEach(async () => {
  await resetDatabase(prisma);
  userId = (await createUser(prisma, { email: 'user@example.com' })).id;
  event = await createEvent(prisma, { seatsAvailable: 10 });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('rollback when booking fails part-way (EC-BKG-19)', () => {
  it('undoes the seat decrement and the insert when a later step fails', async () => {
    const service = createBookingsService({
      db: prisma,
      inventory: realInventory,
      clock,
      bookings: {
        ...realBookings,
        // The seats are already taken and the row inserted when this fails.
        create: async (tx, booking) => {
          await realBookings.create(tx, booking);
          throw failure;
        },
      },
    });

    await expect(service.book(userId, event.id, 3)).rejects.toBe(failure);

    await expect(seats()).resolves.toBe(10);
    await expect(prisma.booking.count()).resolves.toBe(0);
  });
});

describe('rollback when cancellation fails part-way (EC-CAN-10)', () => {
  it('keeps the booking confirmed when returning the seats fails', async () => {
    const booking = await createConfirmedBooking(prisma, { userId, eventId: event.id, tickets: 4 });
    await prisma.event.update({ where: { id: event.id }, data: { seatsAvailable: 6 } });
    const service = createBookingsService({
      db: prisma,
      bookings: realBookings,
      clock,
      inventory: {
        ...realInventory,
        // The booking is already marked cancelled and the seats returned when this fails.
        returnSeats: async (tx, eventId, n) => {
          await realInventory.returnSeats(tx, eventId, n);
          throw failure;
        },
      },
    });

    await expect(service.cancel(userId, booking.id)).rejects.toBe(failure);

    const stored = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect([stored.status, stored.cancelledAt]).toEqual(['confirmed', null]);
    await expect(seats()).resolves.toBe(6);
  });
});

describe('database errors over HTTP', () => {
  it('answers a generic 500 without internal details, and changes nothing', async () => {
    // Every transaction fails; everything else (login, session reload) uses the real database.
    const broken = new Proxy(prisma, {
      get: (target, key, receiver) =>
        key === '$transaction'
          ? () => Promise.reject(failure)
          : (Reflect.get(target, key, receiver) as unknown),
    });
    const app = createTestApp(broken, { clock });
    const session = await loginAs(app, 'user@example.com');

    const res = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set(session.headers)
      .send({ tickets: 1 });

    const error = expectError(res, 500, 'INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toMatch(/connection|10\.0\.0\.5|bookings|stack/i);
    expect(error).toEqual({ code: 'INTERNAL_ERROR', message: expect.any(String) as unknown });
    await expect(seats()).resolves.toBe(10);
  });
});
