import type { Event } from '../../generated/prisma/client.js';
import type { Database } from '../../shared/db/prisma.js';
import type { CreateEventInput } from './events.schemas.js';

export type EventRecord = Event;

export interface EventsRepository {
  /** Rejects with a unique violation (P2002) if the code is used by any event, deleted or not. */
  create(input: CreateEventInput): Promise<EventRecord>;
  /** Not deleted and starting strictly after `now`, soonest first. */
  listUpcoming(now: Date): Promise<EventRecord[]>;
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
  };
}
