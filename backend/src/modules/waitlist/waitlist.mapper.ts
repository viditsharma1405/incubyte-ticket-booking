import type { WaitlistView } from './waitlist.service.js';

/** api-design 7c WaitlistEntry. */
export function toWaitlistEntryDto({ entry, position, notificationEligible }: WaitlistView) {
  const { event } = entry;
  return {
    id: entry.id,
    status: entry.status,
    position,
    notificationEligible,
    joinedAt: entry.joinedAt,
    notifiedAt: entry.notifiedAt,
    notificationExpiresAt: entry.notificationExpiresAt,
    event: {
      id: event.id,
      code: event.code,
      name: event.name,
      venue: event.venue.name,
      city: event.venue.city,
      category: event.category,
      startsAt: event.startsAt,
      removed: event.deletedAt !== null,
    },
  };
}

export type WaitlistEntryDto = ReturnType<typeof toWaitlistEntryDto>;
