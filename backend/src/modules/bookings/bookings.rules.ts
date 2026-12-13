import { AppError } from '../../shared/errors/app-error.js';
import { eventNotFound, eventStarted } from '../../shared/errors/event-errors.js';

type BookingStatus = 'confirmed' | 'cancelled';

export const bookingNotFound = () => new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
export const bookingAlreadyCancelled = () =>
  new AppError(409, 'BOOKING_ALREADY_CANCELLED', 'This booking has already been cancelled.');

function insufficientSeats(seatsAvailable: number): AppError {
  const message =
    seatsAvailable === 0
      ? 'This event is sold out.'
      : seatsAvailable === 1
        ? 'Only 1 seat is available for this event.'
        : `Only ${seatsAvailable} seats are available for this event.`;
  return new AppError(409, 'INSUFFICIENT_SEATS', message);
}

/**
 * Booking checks (BR-03..06), run on the event row while it is locked, so they still hold at
 * commit time (ADR-003). "Started" means startsAt <= now (AMB-08).
 */
export function assertCanBook({
  event,
  tickets,
  now,
}: {
  event: { startsAt: Date; deletedAt: Date | null; seatsAvailable: number } | null;
  tickets: number;
  now: Date;
}): void {
  if (!event || event.deletedAt) throw eventNotFound();
  if (event.startsAt <= now) throw eventStarted('tickets can no longer be booked');
  if (tickets > event.seatsAvailable) throw insufficientSeats(event.seatsAvailable);
}

/**
 * Cancellation checks (BR-07, BR-08), run on the locked event and booking rows. Ownership comes
 * first so a stranger learns nothing about someone else's booking. A removed event's booking can
 * still be cancelled before the start time (ADR-006).
 */
export function assertCanCancel({
  booking,
  event,
  userId,
  now,
}: {
  booking: { userId: string; status: BookingStatus } | null;
  /** deletedAt is accepted but not a reason to refuse (ADR-006). */
  event: { startsAt: Date; deletedAt: Date | null };
  userId: string;
  now: Date;
}): void {
  if (!booking) throw bookingNotFound();
  if (booking.userId !== userId) {
    throw new AppError(403, 'NOT_BOOKING_OWNER', 'You can only cancel your own bookings.');
  }
  if (booking.status !== 'confirmed') throw bookingAlreadyCancelled();
  if (event.startsAt <= now) throw eventStarted('the booking can no longer be cancelled');
}

/**
 * How many tickets a cancellation takes (ADR-027, AMB-46): all that are left when none were asked
 * for, otherwise the count asked for, which must not exceed what is left. Run after
 * assertCanCancel, on the locked booking row.
 */
export function ticketsToCancel({
  booking,
  requested,
}: {
  booking: { tickets: number; cancelledTickets: number };
  requested: number | undefined;
}): number {
  const left = booking.tickets - booking.cancelledTickets;
  if (requested === undefined) return left;
  if (requested > left) {
    throw new AppError(
      409,
      'TOO_MANY_TICKETS',
      `Only ${left} ${left === 1 ? 'ticket' : 'tickets'} on this booking can be cancelled.`,
    );
  }
  return requested;
}

/** Shown to clients as `cancellable` (api-design §2); deletion doesn't affect it. */
export function isCancellable({
  status,
  startsAt,
  now,
}: {
  status: BookingStatus;
  startsAt: Date;
  now: Date;
}): boolean {
  return status === 'confirmed' && startsAt > now;
}
