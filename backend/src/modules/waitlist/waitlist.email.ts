import type { Database } from '../../shared/db/prisma.js';
import { renderTicketsAvailableEmail, type Preparer } from '../notifications/index.js';

/**
 * Rechecks a waitlist availability email right before each send (ADR-023, AMB-37) and renders
 * it. Read without locks: the facts can change a moment later, which is why the email promises
 * nothing and booking still checks seats under the event lock.
 */
export function createTicketsAvailablePreparer({
  db,
  appOrigin,
}: {
  db: Database;
  /** APP_ORIGIN: links point at the frontend. */
  appOrigin: string;
}): Preparer {
  return async (notification, now) => {
    if (!notification.waitlistEntryId) return { skip: 'window_closed' };
    const entry = await db.waitlistEntry.findUnique({
      where: { id: notification.waitlistEntryId },
      select: {
        status: true,
        notificationExpiresAt: true,
        user: { select: { email: true, name: true, role: true } },
        event: {
          select: {
            id: true,
            name: true,
            startsAt: true,
            deletedAt: true,
            seatsAvailable: true,
            venue: { select: { name: true, city: true } },
          },
        },
      },
    });
    if (!entry) return { skip: 'window_closed' };
    const { event, user } = entry;
    if (event.deletedAt || event.startsAt <= now) return { skip: 'event_unavailable' };
    if (
      entry.status !== 'notified' ||
      !entry.notificationExpiresAt ||
      entry.notificationExpiresAt <= now
    ) {
      return { skip: 'window_closed' };
    }
    if (user.role !== 'user') return { skip: 'not_customer' };
    if (event.seatsAvailable <= 0) return { skip: 'no_seats' };

    return {
      send: renderTicketsAvailableEmail({
        to: user.email,
        recipientName: user.name,
        eventName: event.name,
        venue: event.venue.name,
        city: event.venue.city,
        startsAt: event.startsAt,
        notificationExpiresAt: entry.notificationExpiresAt,
        eventUrl: `${appOrigin}/events/${event.id}`,
      }),
    };
  };
}
