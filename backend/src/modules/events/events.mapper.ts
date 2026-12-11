import type { EventCategory } from '../../generated/prisma/enums.js';
import { formatMoney } from '../../shared/money/money.js';
import type { EventRecord } from './events.repository.js';

export interface EventDto {
  id: string;
  code: string;
  name: string;
  venueId: string;
  /** The venue's name; with `city` it tells apart venues with the same name (ADR-019). */
  venue: string;
  city: string;
  category: EventCategory;
  startsAt: string;
  ticketPrice: string;
  seatsAvailable: number;
  createdAt: string;
  updatedAt: string;
}

/** The public shape of an event (api-design section 2). `deletedAt` is never exposed. */
export function toEventDto(event: EventRecord): EventDto {
  return {
    id: event.id,
    code: event.code,
    name: event.name,
    venueId: event.venueId,
    venue: event.venue.name,
    city: event.venue.city,
    category: event.category,
    startsAt: event.startsAt.toISOString(),
    ticketPrice: formatMoney(event.ticketPrice),
    seatsAvailable: event.seatsAvailable,
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
  };
}
