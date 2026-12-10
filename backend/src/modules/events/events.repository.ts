import type { Event } from '../../generated/prisma/client.js';
import type { Database } from '../../shared/db/prisma.js';
import type { CreateEventInput } from './events.schemas.js';

export type EventRecord = Event;

export interface EventsRepository {
  /** Rejects with a unique violation (P2002) if the code is used by any event, deleted or not. */
  create(input: CreateEventInput): Promise<EventRecord>;
}

export function createEventsRepository(db: Database): EventsRepository {
  return {
    create: (input) => db.event.create({ data: input }),
  };
}
