import { AppError } from '../../shared/errors/app-error.js';
import { eventNotFound, eventStarted } from '../../shared/errors/event-errors.js';

/** Waitlist statuses (ADR-024). booked, expired, left and closed are final. */
export type WaitlistStatus = 'waiting' | 'notified' | 'booked' | 'expired' | 'left' | 'closed';

export const ACTIVE_STATUSES: readonly WaitlistStatus[] = ['waiting', 'notified'];

export const waitlistEntryNotFound = () =>
  new AppError(404, 'WAITLIST_ENTRY_NOT_FOUND', 'Waitlist entry not found.');

export const alreadyOnWaitlist = () =>
  new AppError(409, 'ALREADY_ON_WAITLIST', "You're already on the waitlist for this event.");

/**
 * Join checks (BR-21, AMB-28), run on the locked event row so a cancellation or add-seats can't
 * slip in between the check and the insert. Same wording for customers and admins.
 */
export function assertCanJoin({
  event,
  now,
  alreadyActive,
  activeEntries,
  maxActiveEntries,
}: {
  event: { startsAt: Date; deletedAt: Date | null; seatsAvailable: number } | null;
  now: Date;
  alreadyActive: boolean;
  activeEntries: number;
  maxActiveEntries: number;
}): void {
  if (!event || event.deletedAt) throw eventNotFound();
  if (event.startsAt <= now) throw eventStarted('you can no longer join its waitlist');
  if (event.seatsAvailable > 0) {
    throw new AppError(
      409,
      'SEATS_AVAILABLE',
      "This event isn't sold out, so there's no waitlist right now.",
    );
  }
  if (alreadyActive) throw alreadyOnWaitlist();
  if (activeEntries >= maxActiveEntries) {
    throw new AppError(
      409,
      'WAITLIST_LIMIT_EXCEEDED',
      `You can be on at most ${maxActiveEntries} waitlists at a time.`,
    );
  }
}

/** Leave checks (BR-24): ownership first, so a stranger learns nothing about the entry's state. */
export function assertCanLeave({
  entry,
  userId,
}: {
  entry: { userId: string; status: WaitlistStatus } | null;
  userId: string;
}): void {
  if (!entry) throw waitlistEntryNotFound();
  if (entry.userId !== userId) {
    throw new AppError(403, 'NOT_WAITLIST_OWNER', 'You can only leave your own waitlist entries.');
  }
  if (!ACTIVE_STATUSES.includes(entry.status)) {
    throw new AppError(409, 'WAITLIST_ENTRY_NOT_ACTIVE', 'This waitlist entry has already ended.');
  }
}
