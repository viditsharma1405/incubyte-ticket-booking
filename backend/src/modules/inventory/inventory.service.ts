import type { EventWithVenue } from './inventory.repository.js';
import type { Clock } from '../../shared/clock/clock.js';
import type { Database } from '../../shared/db/prisma.js';
import { inTransaction } from '../../shared/db/transaction.js';
import type { InventoryRepository } from './inventory.repository.js';
import { assertCanAddSeats } from './inventory.rules.js';

export interface InventoryService {
  addSeats(eventId: string, seats: number): Promise<EventWithVenue>;
}

export function createInventoryService({
  db,
  inventory,
  clock,
  maxSeatsPerEvent,
}: {
  db: Database;
  inventory: InventoryRepository;
  clock: Clock;
  maxSeatsPerEvent: number;
}): InventoryService {
  return {
    // database-design 6.4: lock -> check on the locked row -> increment -> commit.
    addSeats: (eventId, seats) =>
      inTransaction(db, async (tx) => {
        const event = await inventory.lockEvent(tx, eventId);
        // The confirmed count is stable: bookings and cancellations need the same lock.
        const confirmedTickets = event ? await inventory.confirmedTickets(tx, eventId) : 0;
        assertCanAddSeats({ event, confirmedTickets, seats, now: clock.now(), maxSeatsPerEvent });
        return inventory.addSeats(tx, eventId, seats);
      }),
  };
}
