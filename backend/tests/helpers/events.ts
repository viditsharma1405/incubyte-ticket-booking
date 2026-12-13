import { Prisma } from '../../src/generated/prisma/client.js';
import type { EventCategory } from '../../src/generated/prisma/enums.js';
import type { Database } from '../../src/shared/db/prisma.js';

/** Fixed "now" for event tests; events are placed relative to it, never to the wall clock. */
export const NOW = new Date('2027-01-15T10:00:00.000Z');

export const inFuture = (ms: number) => new Date(NOW.getTime() + ms);
export const DAY = 24 * 60 * 60 * 1000;

let counter = 0;

/**
 * Creates an event directly in the database, so tests can set up states the API forbids
 * (past, deleted, any seat count).
 */
export async function createEvent(
  db: Database,
  overrides: Partial<{
    code: string;
    name: string;
    /** Name of a new venue just for this event (in its own city, so dates never clash). */
    venue: string;
    /** An existing venue instead. */
    venueId: string;
    category: EventCategory;
    startsAt: Date;
    ticketPrice: string;
    seatsAvailable: number;
    deletedAt: Date | null;
  }> = {},
) {
  counter += 1;
  const { venue = 'City Arena', venueId, ...fields } = overrides;
  const venueRow = venueId
    ? { id: venueId }
    : await db.venue.create({ data: { name: venue, city: `Testpur ${counter}` } });
  return db.event.create({
    data: {
      code: `TEST-${counter}`,
      name: `Event ${counter}`,
      venueId: venueRow.id,
      category: 'concert',
      startsAt: inFuture(30 * DAY),
      ticketPrice: '25.00',
      seatsAvailable: 100,
      ...fields,
    },
  });
}

/** Inserts a confirmed booking directly, bypassing the API (for setting up states). */
export async function createConfirmedBooking(
  db: Database,
  {
    userId,
    eventId,
    tickets,
    unitPrice = '25.00',
  }: { userId: string; eventId: string; tickets: number; unitPrice?: string },
) {
  return db.booking.create({
    data: {
      userId,
      eventId,
      tickets,
      unitPrice,
      totalPrice: new Prisma.Decimal(unitPrice).times(tickets).toFixed(2),
      status: 'confirmed',
      bookedAt: NOW,
    },
  });
}

/** Seats available and capacity (available + confirmed tickets, ADR-004) of an event. */
export async function capacityOf(db: Database, eventId: string) {
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId } });
  const { _sum } = await db.booking.aggregate({
    _sum: { tickets: true, cancelledTickets: true },
    where: { eventId, status: 'confirmed' },
  });
  const confirmed = (_sum.tickets ?? 0) - (_sum.cancelledTickets ?? 0);
  return { seats: event.seatsAvailable, capacity: event.seatsAvailable + confirmed };
}
