import type { EventWithVenue } from './inventory.repository.js';
import type { Clock } from '../../shared/clock/clock.js';
import type { Database } from '../../shared/db/prisma.js';
import { inTransaction } from '../../shared/db/transaction.js';
import type { InventoryRepository } from './inventory.repository.js';
import { noInventoryHooks, type InventoryHooks } from './inventory.hooks.js';
import { assertCanAddSeats } from './inventory.rules.js';

export interface InventoryService {
  addSeats(eventId: string, seats: number): Promise<EventWithVenue>;
}

export function createInventoryService({
  db,
  inventory,
  clock,
  maxSeatsPerEvent,
  hooks = noInventoryHooks,
}: {
  db: Database;
  inventory: InventoryRepository;
  clock: Clock;
  maxSeatsPerEvent: number;
  /** Run inside the transaction after the increase (the waitlist, ADR-024). */
  hooks?: InventoryHooks;
}): InventoryService {
  return {
    // database-design 6.4: lock -> check on the locked row -> increment -> commit.
    addSeats: (eventId, seats) =>
      inTransaction(db, async (tx) => {
        const event = await inventory.lockEvent(tx, eventId);
        // The confirmed count is stable: bookings and cancellations need the same lock.
        const confirmedTickets = event ? await inventory.confirmedTickets(tx, eventId) : 0;
        const now = clock.now();
        assertCanAddSeats({ event, confirmedTickets, seats, now, maxSeatsPerEvent });
        const updated = await inventory.addSeats(tx, eventId, seats);
        await hooks.afterSeatsAdded(tx, eventId, now);
        return updated;
      }),
  };
}
