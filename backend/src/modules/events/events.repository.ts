import type { Event } from '../../generated/prisma/client.js';
import type { Database } from '../../shared/db/prisma.js';
import type { CreateEventInput, SearchEventsQuery, UpdateEventInput } from './events.schemas.js';

export type EventRecord = Event;

export interface EventsRepository {
  /** Rejects with a unique violation (P2002) if the code is used by any event, deleted or not. */
  create(input: CreateEventInput): Promise<EventRecord>;
  /** Not deleted and starting strictly after `now`, soonest first. */
  listUpcoming(now: Date): Promise<EventRecord[]>;
  /** Upcoming, not deleted, matching every given filter; same order as the list. */
  search(query: SearchEventsQuery, now: Date): Promise<EventRecord[]>;
  /** Any event with this id, including deleted ones (used to explain a failed write). */
  findById(id: string): Promise<EventRecord | null>;
  /**
   * One conditional UPDATE: applies only to an event that is not deleted and starts after
   * `now`; rejects with P2025 otherwise and P2002 for a code that is taken.
   */
  updateIfEditable(id: string, changes: UpdateEventInput, now: Date): Promise<EventRecord>;
  /** Sets deleted_at if the event is not deleted yet; returns whether a row changed. */
  softDelete(id: string, now: Date): Promise<boolean>;
}

/**
 * Prisma's `contains` becomes ILIKE '%term%' without escaping LIKE wildcards, so a search for
 * "%" would match everything. Escape them (and the escape character) to match literally.
 */
function literal(term: string | undefined) {
  if (term === undefined) return undefined;
  return { contains: term.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
}

/** Deterministic order for list and search: start time, then name, then id. */
const upcomingOrder = [{ startsAt: 'asc' }, { name: 'asc' }, { id: 'asc' }] as const;

export function createEventsRepository(db: Database): EventsRepository {
  return {
    create: (input) => db.event.create({ data: input }),
    // Served by the partial index events_upcoming_idx (starts_at WHERE deleted_at IS NULL).
    listUpcoming: (now) =>
      db.event.findMany({
        where: { deletedAt: null, startsAt: { gt: now } },
        orderBy: [...upcomingOrder],
      }),
    search: (query, now) =>
      db.event.findMany({
        where: {
          deletedAt: null,
          startsAt: { gt: now, gte: query.from, lte: query.to },
          name: literal(query.name),
          venue: literal(query.venue),
          category: query.category,
          ticketPrice: { gte: query.minPrice, lte: query.maxPrice },
        },
        orderBy: [...upcomingOrder],
      }),
    findById: (id) => db.event.findUnique({ where: { id } }),
    updateIfEditable: (id, changes, now) =>
      db.event.update({ where: { id, deletedAt: null, startsAt: { gt: now } }, data: changes }),
    softDelete: async (id, now) => {
      const { count } = await db.event.updateMany({
        where: { id, deletedAt: null },
        data: { deletedAt: now },
      });
      return count === 1;
    },
  };
}
