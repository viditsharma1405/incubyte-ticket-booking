import { AppError } from '../../shared/errors/app-error.js';
import { eventNotFound, eventStarted } from '../../shared/errors/event-errors.js';

export interface LockedEvent {
  startsAt: Date;
  deletedAt: Date | null;
  seatsAvailable: number;
}

/**
 * Decides whether `seats` may be added (BR-09, AMB-14, ADR-015). Pure: it is called inside the
 * transaction with the locked event row, the confirmed ticket count and the clock's now.
 * Capacity counts confirmed tickets, so a later cancellation can never exceed the limit.
 */
export function assertCanAddSeats({
  event,
  confirmedTickets,
  seats,
  now,
  maxSeatsPerEvent,
}: {
  event: LockedEvent | null;
  confirmedTickets: number;
  seats: number;
  now: Date;
  maxSeatsPerEvent: number;
}): void {
  if (!event || event.deletedAt) throw eventNotFound();
  if (event.startsAt <= now) throw eventStarted('seats can no longer be added');
  const capacity = event.seatsAvailable + confirmedTickets + seats;
  if (capacity > maxSeatsPerEvent) {
    throw new AppError(
      409,
      'SEAT_LIMIT_EXCEEDED',
      `Adding ${seats} seats would raise the event's capacity to ${capacity}, above the limit of ${maxSeatsPerEvent}.`,
    );
  }
}
