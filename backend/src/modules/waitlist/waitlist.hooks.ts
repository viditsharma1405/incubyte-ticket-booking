import type { BookingHooks } from '../bookings/index.js';
import type { InventoryHooks } from '../inventory/index.js';
import type { WaitlistRepository } from './waitlist.repository.js';

/**
 * The waitlist's part of booking, cancellation and add-seats (BR-25, ADR-024). Runs inside their
 * transaction while the event row is locked (lock order event -> booking -> entry -> wake-up), so
 * a rollback discards these writes too. Records signals only: the worker notifies later.
 */
export function createWaitlistHooks({
  waitlist,
}: {
  waitlist: WaitlistRepository;
}): BookingHooks & InventoryHooks {
  return {
    async afterBooked(tx, booking, now) {
      const was = await waitlist.markBooked(tx, booking.eventId, booking.userId, now);
      // A notified customer booking ends their window: the next customer may be notified.
      if (was === 'notified') {
        await waitlist.requestProcessing(tx, booking.eventId, now, 'notified_user_booked');
      }
    },

    afterCancelled: (tx, booking, now) =>
      waitlist.requestProcessing(tx, booking.eventId, now, 'seats_released'),

    afterSeatsAdded: (tx, eventId, now) =>
      waitlist.requestProcessing(tx, eventId, now, 'seats_added'),
  };
}
