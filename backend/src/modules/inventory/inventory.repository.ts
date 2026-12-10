import type { Event } from '../../generated/prisma/client.js';
import type { Transaction } from '../../shared/db/transaction.js';
import type { LockedEvent } from './inventory.rules.js';

/**
 * Every change to events.seats_available goes through this module (ADR-004), always inside a
 * transaction that first locks the event row (ADR-003, lock order: event before booking).
 */
export interface InventoryRepository {
  /** SELECT ... FOR UPDATE: concurrent writers of this event wait until we commit. */
  lockEvent(tx: Transaction, eventId: string): Promise<LockedEvent | null>;
  confirmedTickets(tx: Transaction, eventId: string): Promise<number>;
  /** Atomic increment in SQL (seats = seats + n), no read-modify-write in application code. */
  addSeats(tx: Transaction, eventId: string, seats: number): Promise<Event>;
}

interface LockedRow {
  starts_at: Date;
  deleted_at: Date | null;
  seats_available: number;
}

export function createInventoryRepository(): InventoryRepository {
  return {
    async lockEvent(tx, eventId) {
      // Prisma's query builder has no FOR UPDATE; the tagged template is parameterised.
      const rows = await tx.$queryRaw<LockedRow[]>`
        SELECT starts_at, deleted_at, seats_available
          FROM events
         WHERE id = ${eventId}::uuid
           FOR UPDATE`;
      const row = rows[0];
      return row
        ? {
            startsAt: row.starts_at,
            deletedAt: row.deleted_at,
            seatsAvailable: row.seats_available,
          }
        : null;
    },

    async confirmedTickets(tx, eventId) {
      const { _sum } = await tx.booking.aggregate({
        _sum: { tickets: true },
        where: { eventId, status: 'confirmed' },
      });
      return _sum.tickets ?? 0;
    },

    addSeats: (tx, eventId, seats) =>
      tx.event.update({ where: { id: eventId }, data: { seatsAvailable: { increment: seats } } }),
  };
}
