import type { Clock } from '../../shared/clock/clock.js';
import type { Database } from '../../shared/db/prisma.js';
import { inTransaction } from '../../shared/db/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import type { InventoryRepository } from '../inventory/index.js';
import { noBookingHooks, type BookingHooks } from './bookings.hooks.js';
import type { BookingRecord, BookingsRepository } from './bookings.repository.js';
import {
  assertCanBook,
  assertCanCancel,
  bookingAlreadyCancelled,
  bookingNotFound,
  ticketsToCancel,
} from './bookings.rules.js';

export interface BookingsService {
  book(userId: string, eventId: string, tickets: number): Promise<BookingRecord>;
  /** The user's bookings, both statuses, removed events included, newest first. */
  listMine(userId: string): Promise<BookingRecord[]>;
  /** Cancels `tickets` of the booking's remaining tickets, or all of them (ADR-027). */
  cancel(userId: string, bookingId: string, tickets?: number): Promise<BookingRecord>;
}

export function createBookingsService({
  db,
  bookings,
  inventory,
  clock,
  hooks = noBookingHooks,
}: {
  db: Database;
  bookings: BookingsRepository;
  inventory: InventoryRepository;
  clock: Clock;
  /** Run inside the transaction after the seat change (the waitlist, ADR-024). */
  hooks?: BookingHooks;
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
        const booking = await bookings.create(tx, {
          userId,
          eventId,
          tickets,
          unitPrice: event.ticketPrice,
          totalPrice: event.ticketPrice.times(tickets),
          bookedAt: now,
        });
        await hooks.afterBooked(tx, { id: booking.id, userId, eventId }, now);
        return booking;
      }),

    listMine: (userId) => bookings.listForUser(userId),

    // database-design 6.3 / ADR-003: lock event, then booking; revalidate; conditional cancel;
    // only then return the seats. One transaction, so neither write can happen alone.
    async cancel(userId, bookingId, requested) {
      const eventId = await bookings.findEventId(bookingId);
      if (!eventId) throw bookingNotFound();
      return inTransaction(db, async (tx) => {
        const event = await inventory.lockEvent(tx, eventId);
        const booking = await bookings.lockBooking(tx, bookingId);
        const now = clock.now();
        // The FK (ON DELETE RESTRICT) keeps the event row; a missing one is treated like no booking.
        if (!event) throw bookingNotFound();
        assertCanCancel({ booking, event, userId, now });
        // assertCanCancel has thrown for a missing booking.
        const tickets = ticketsToCancel({ booking: booking!, requested });
        const cancelled = await bookings.cancelTickets(tx, bookingId, tickets, now);
        // Unreachable while the booking row is locked; kept so seats can never return twice.
        if (!cancelled) throw bookingAlreadyCancelled();
        await inventory.returnSeats(tx, eventId, tickets);
        await hooks.afterCancelled(tx, { id: bookingId, userId, eventId }, now);
        return cancelled;
      });
    },
  };
}
