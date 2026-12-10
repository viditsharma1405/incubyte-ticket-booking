import type { Clock } from '../../shared/clock/clock.js';
import type { Database } from '../../shared/db/prisma.js';
import { inTransaction } from '../../shared/db/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import type { InventoryRepository } from '../inventory/index.js';
import type { BookingRecord, BookingsRepository } from './bookings.repository.js';
import { assertCanBook } from './bookings.rules.js';

export interface BookingsService {
  book(userId: string, eventId: string, tickets: number): Promise<BookingRecord>;
  /** The user's bookings, both statuses, removed events included, newest first. */
  listMine(userId: string): Promise<BookingRecord[]>;
}

export function createBookingsService({
  db,
  bookings,
  inventory,
  clock,
}: {
  db: Database;
  bookings: BookingsRepository;
  inventory: InventoryRepository;
  clock: Clock;
}): BookingsService {
  return {
    // database-design 6.2 / ADR-003: lock -> check -> conditional decrement -> insert, one tx.
    book: (userId, eventId, tickets) =>
      inTransaction(db, async (tx) => {
        const event = await inventory.lockEvent(tx, eventId);
        // Read the clock after the lock: we may have waited for another booking to commit.
        const now = clock.now();
        assertCanBook({ event, tickets, now });
        if (!event || !(await inventory.takeSeats(tx, eventId, tickets))) {
          // Unreachable while the lock is held; kept so a future change can't oversell.
          throw new AppError(
            409,
            'INSUFFICIENT_SEATS',
            'Not enough seats are available for this event.',
          );
        }
        // The price snapshot is the one read under the lock (BR-05, EC-BKG-18).
        return bookings.create(tx, {
          userId,
          eventId,
          tickets,
          unitPrice: event.ticketPrice,
          totalPrice: event.ticketPrice.times(tickets),
          bookedAt: now,
        });
      }),

    listMine: (userId) => bookings.listForUser(userId),
  };
}
