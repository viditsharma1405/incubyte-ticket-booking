import { Prisma } from '../../generated/prisma/client.js';
import type { Transaction } from '../../shared/db/transaction.js';
import type { LockedEvent } from './inventory.rules.js';

/**
 * Every change to events.seats_available goes through this module (ADR-004), always inside a
 * transaction that first locks the event row (ADR-003, lock order: event before booking).
 */
/** The locked event row, including deleted events (callers decide what deletion means). */
export interface EventLock extends LockedEvent {
  ticketPrice: Prisma.Decimal;
}

/** The event as the add-seats response presents it (with its venue). */
export type EventWithVenue = Prisma.EventGetPayload<{ include: { venue: true } }>;

export interface InventoryRepository {
  /** SELECT ... FOR UPDATE: concurrent writers of this event wait until we commit. */
  lockEvent(tx: Transaction, eventId: string): Promise<EventLock | null>;
  confirmedTickets(tx: Transaction, eventId: string): Promise<number>;
  /** Atomic increment in SQL (seats = seats + n), no read-modify-write in application code. */
  addSeats(tx: Transaction, eventId: string, seats: number): Promise<EventWithVenue>;
  /**
   * Booking: seats = seats - n only WHERE the event is not deleted and has >= n seats. Returns
   * false if no row matched. A safeguard behind the checks made under the lock (ADR-003).
   */
  takeSeats(tx: Transaction, eventId: string, seats: number): Promise<boolean>;
  /** Cancellation: seats = seats + n, also for a removed event (ADR-006). */
  returnSeats(tx: Transaction, eventId: string, seats: number): Promise<void>;
}

interface LockedRow {
  ticket_price: Prisma.Decimal | string;
  starts_at: Date;
  deleted_at: Date | null;
  seats_available: number;
}

export function createInventoryRepository(): InventoryRepository {
  return {
    async lockEvent(tx, eventId) {
      // Prisma's query builder has no FOR UPDATE; the tagged template is parameterised.
      const rows = await tx.$queryRaw<LockedRow[]>`
        SELECT ticket_price, starts_at, deleted_at, seats_available
          FROM events
         WHERE id = ${eventId}::uuid
           FOR UPDATE`;
      const row = rows[0];
      return row
        ? {
            ticketPrice: new Prisma.Decimal(row.ticket_price),
            startsAt: row.starts_at,
            deletedAt: row.deleted_at,
            seatsAvailable: row.seats_available,
          }
        : null;
    },

    // Booked minus cancelled, so a partly cancelled booking counts only what is left (ADR-027).
    async confirmedTickets(tx, eventId) {
      const { _sum } = await tx.booking.aggregate({
        _sum: { tickets: true, cancelledTickets: true },
        where: { eventId, status: 'confirmed' },
      });
      return (_sum.tickets ?? 0) - (_sum.cancelledTickets ?? 0);
    },

    addSeats: (tx, eventId, seats) =>
      tx.event.update({
        where: { id: eventId },
        data: { seatsAvailable: { increment: seats } },
        include: { venue: true },
      }),

    async takeSeats(tx, eventId, seats) {
      const { count } = await tx.event.updateMany({
        where: { id: eventId, deletedAt: null, seatsAvailable: { gte: seats } },
        data: { seatsAvailable: { decrement: seats } },
      });
      return count === 1;
    },

    async returnSeats(tx, eventId, seats) {
      await tx.event.update({
        where: { id: eventId },
        data: { seatsAvailable: { increment: seats } },
      });
    },
  };
}
