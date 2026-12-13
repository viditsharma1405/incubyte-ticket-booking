import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createBookingsRepository,
  createBookingsService,
} from '../../src/modules/bookings/index.js';
import { createInventoryRepository } from '../../src/modules/inventory/index.js';
import type { Transaction } from '../../src/shared/db/transaction.js';
import { AppError } from '../../src/shared/errors/app-error.js';
import { createUser } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createConfirmedBooking, createEvent } from '../helpers/events.js';

/*
 * The second and third layers of ADR-003. While the row locks work these paths are unreachable,
 * so each test feeds the service a stale "locked" read, the way a missing or broken lock would,
 * and checks that the conditional SQL still refuses the write.
 */
const prisma = createTestPrisma();
const clock = { now: () => NOW };
const bookingsRepo = createBookingsRepository(prisma);
const inventory = createInventoryRepository();

let userId: string;

const codeOf = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return (error as AppError).code;
};

beforeEach(async () => {
  await resetDatabase(prisma);
  userId = (await createUser(prisma, { email: 'user@example.com' })).id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('conditional seat decrement', () => {
  it('refuses to oversell when the locked read was stale: 409, nothing written', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 2 });
    const service = createBookingsService({
      db: prisma,
      bookings: bookingsRepo,
      clock,
      // Pretend the lock returned an out-of-date row that still shows 50 seats.
      inventory: {
        ...inventory,
        lockEvent: async (tx, id) => ({
          ...(await inventory.lockEvent(tx, id))!,
          seatsAvailable: 50,
        }),
      },
    });

    await expect(codeOf(service.book(userId, event.id, 5))).resolves.toBe('INSUFFICIENT_SEATS');
    await expect(
      prisma.event.findUniqueOrThrow({ where: { id: event.id } }),
    ).resolves.toMatchObject({
      seatsAvailable: 2,
    });
    await expect(prisma.booking.count()).resolves.toBe(0);
  });

  it('refuses a deleted event even if the locked read missed the deletion', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 5, deletedAt: NOW });
    const service = createBookingsService({
      db: prisma,
      bookings: bookingsRepo,
      clock,
      inventory: {
        ...inventory,
        lockEvent: async (tx, id) => ({ ...(await inventory.lockEvent(tx, id))!, deletedAt: null }),
      },
    });

    await expect(codeOf(service.book(userId, event.id, 1))).resolves.toBe('INSUFFICIENT_SEATS');
    await expect(prisma.booking.count()).resolves.toBe(0);
  });
});

describe('conditional cancel', () => {
  it('refuses a second cancel when the locked read was stale: 409, seats returned once', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 6 });
    const booking = await createConfirmedBooking(prisma, { userId, eventId: event.id, tickets: 4 });
    await prisma.booking.update({
      where: { id: booking.id },
      data: { status: 'cancelled', cancelledTickets: 4, cancelledAt: NOW },
    });
    const service = createBookingsService({
      db: prisma,
      inventory,
      clock,
      // Pretend the lock returned an out-of-date row that still says "confirmed".
      bookings: {
        ...bookingsRepo,
        lockBooking: async (tx, id) => ({
          ...(await bookingsRepo.lockBooking(tx, id))!,
          status: 'confirmed',
          cancelledTickets: 0,
        }),
      },
    });

    await expect(codeOf(service.cancel(userId, booking.id))).resolves.toBe(
      'BOOKING_ALREADY_CANCELLED',
    );
    await expect(
      prisma.event.findUniqueOrThrow({ where: { id: event.id } }),
    ).resolves.toMatchObject({
      seatsAvailable: 6,
    });
  });

  it('answers 404 if the event row cannot be found (the RESTRICT foreign key prevents this)', async () => {
    const event = await createEvent(prisma);
    const booking = await createConfirmedBooking(prisma, { userId, eventId: event.id, tickets: 1 });
    const service = createBookingsService({
      db: prisma,
      bookings: bookingsRepo,
      clock,
      inventory: { ...inventory, lockEvent: () => Promise.resolve(null) },
    });

    await expect(codeOf(service.cancel(userId, booking.id))).resolves.toBe('BOOKING_NOT_FOUND');
  });

  it('passes on unexpected errors from the conditional cancel unchanged', async () => {
    const failure = new Error('connection lost');
    const tx = { $executeRaw: () => Promise.reject(failure) } as unknown as Transaction;

    await expect(bookingsRepo.cancelTickets(tx, 'any-id', 1, NOW)).rejects.toBe(failure);
  });
});
