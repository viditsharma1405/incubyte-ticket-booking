import type { Transaction } from '../../shared/db/transaction.js';

/**
 * Called inside the booking or cancellation transaction, after the seat change and while the
 * event row is still locked (ADR-024). Owned here so bookings knows no other module: app.ts plugs
 * in the waitlist. Hooks only write rows; they never call the network (ADR-023).
 */
export interface BookingHooks {
  afterBooked(
    tx: Transaction,
    booking: { id: string; userId: string; eventId: string },
    now: Date,
  ): Promise<void>;
  afterCancelled(
    tx: Transaction,
    booking: { id: string; userId: string; eventId: string },
    now: Date,
  ): Promise<void>;
}

export const noBookingHooks: BookingHooks = {
  afterBooked: () => Promise.resolve(),
  afterCancelled: () => Promise.resolve(),
};
