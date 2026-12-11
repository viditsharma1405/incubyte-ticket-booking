import type { Prisma } from '../../generated/prisma/client.js';
import type { Database } from '../../shared/db/prisma.js';
import type { Transaction } from '../../shared/db/transaction.js';
import { formatGeneratedCode } from './events.codes.js';
import type { SearchEventsQuery } from './events.schemas.js';

/** Every event is read with its venue (name and city are part of the response, ADR-019). */
const withVenue = { venue: true } as const;

export type EventRecord = Prisma.EventGetPayload<{ include: typeof withVenue }>;

/** The stored fields of a new event; the venue is resolved by the venues module first. */
export interface NewEvent {
  code: string;
  name: string;
  venueId: string;
  category: EventRecord['category'];
  startsAt: Date;
  ticketPrice: string;
  seatsAvailable: number;
}

export type EventChanges = Partial<Omit<NewEvent, 'seatsAvailable'>>;

export interface EventsRepository {
  /**
   * Rejects with a unique violation (P2002) if the code is used by any event, deleted or not
   * (events_code_key), or the venue already has an active event that date (events_venue_day_key).
   */
  create(tx: Transaction, event: NewEvent): Promise<EventRecord>;
  /** The next code from the event_code_seq sequence, e.g. EVT-000123 (ADR-020). */
  nextGeneratedCode(tx: Transaction): Promise<string>;
  /** Not deleted and starting strictly after `now`, soonest first. */
  listUpcoming(now: Date): Promise<EventRecord[]>;
  /** Upcoming, not deleted, matching every given filter; same order as the list. */
  search(query: SearchEventsQuery, now: Date): Promise<EventRecord[]>;
  /** Any event with this id, including deleted ones (used to explain a failed write). */
  findById(id: string): Promise<EventRecord | null>;
  /**
   * One conditional UPDATE: applies only to an event that is not deleted and starts after
   * `now`; rejects with P2025 otherwise and P2002 for a taken code or an occupied venue date.
   */
  updateIfEditable(
    tx: Transaction,
    id: string,
    changes: EventChanges,
    now: Date,
  ): Promise<EventRecord>;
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
    create: (tx, event) => tx.event.create({ data: event, include: withVenue }),

    async nextGeneratedCode(tx) {
      const [row] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('event_code_seq') AS n`;
      return formatGeneratedCode(row.n);
    },

    // Served by the partial index events_upcoming_idx (starts_at WHERE deleted_at IS NULL).
    listUpcoming: (now) =>
      db.event.findMany({
        where: { deletedAt: null, startsAt: { gt: now } },
        orderBy: [...upcomingOrder],
        include: withVenue,
      }),

    search: (query, now) =>
      db.event.findMany({
        where: {
          deletedAt: null,
          startsAt: { gt: now, gte: query.from, lte: query.to },
          name: literal(query.name),
          // The venue filter matches the venue's name, as before venues had their own table.
          ...(query.venue !== undefined ? { venue: { name: literal(query.venue) } } : {}),
          category: query.category,
          ticketPrice: { gte: query.minPrice, lte: query.maxPrice },
        },
        orderBy: [...upcomingOrder],
        include: withVenue,
      }),

    findById: (id) => db.event.findUnique({ where: { id }, include: withVenue }),

    updateIfEditable: (tx, id, changes, now) =>
      tx.event.update({
        where: { id, deletedAt: null, startsAt: { gt: now } },
        data: changes,
        include: withVenue,
      }),

    softDelete: async (id, now) => {
      const { count } = await db.event.updateMany({
        where: { id, deletedAt: null },
        data: { deletedAt: now },
      });
      return count === 1;
    },
  };
}
