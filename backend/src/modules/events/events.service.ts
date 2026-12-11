import type { Clock } from '../../shared/clock/clock.js';
import { isRecordNotFound, violatedUniqueIndex } from '../../shared/db/errors.js';
import type { Database } from '../../shared/db/prisma.js';
import { inTransaction } from '../../shared/db/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import { eventNotFound, eventStarted } from '../../shared/errors/event-errors.js';
import { fieldError } from '../../shared/http/validation.js';
import { venueDateOf, type VenueRecord, type VenuesService } from '../venues/index.js';
import { RESERVED_CODE_MESSAGE, isReservedCode } from './events.codes.js';
import type { EventRecord, EventsRepository } from './events.repository.js';
import type { CreateEventInput, SearchEventsQuery, UpdateEventInput } from './events.schemas.js';

export interface EventsService {
  create(input: CreateEventInput): Promise<EventRecord>;
  listUpcoming(): Promise<EventRecord[]>;
  search(query: SearchEventsQuery): Promise<EventRecord[]>;
  /** A non-deleted event, started or not (the details page). */
  get(id: string): Promise<EventRecord>;
  update(id: string, changes: UpdateEventInput): Promise<EventRecord>;
  remove(id: string): Promise<void>;
}

function codeTaken(code: string): AppError {
  return new AppError(
    409,
    'EVENT_CODE_TAKEN',
    `Event code ${code} is already used by an existing or removed event.`,
  );
}

function venueUnavailable(venue: Pick<VenueRecord, 'name' | 'city'>, startsAt: Date): AppError {
  return new AppError(
    409,
    'VENUE_UNAVAILABLE',
    `${venue.name}, ${venue.city} already has an event on ${venueDateOf(startsAt)}.`,
  );
}

export function createEventsService({
  db,
  events,
  venues,
  clock,
}: {
  db: Database;
  events: EventsRepository;
  venues: VenuesService;
  clock: Clock;
}): EventsService {
  return {
    async create({ venue: choice, code: requestedCode, ...fields }) {
      // Events must start in the future (AMB-09); "now" is the application clock (ADR-012).
      if (fields.startsAt <= clock.now()) throw fieldError('startsAt', 'must be in the future');
      let venue: VenueRecord | undefined;
      let code = requestedCode;
      try {
        // One transaction: a new venue is kept only if the event is stored (ADR-019).
        return await inTransaction(db, async (tx) => {
          venue = await venues.resolveForEvent(tx, choice);
          // No code given: the server issues the next one (ADR-020).
          code ??= await events.nextGeneratedCode(tx);
          return events.create(tx, { ...fields, code, venueId: venue.id });
        });
      } catch (error) {
        // Unique indexes decide, also for concurrent requests and deleted events' codes.
        // PostgreSQL checks the code index first, so a taken code is reported first.
        const index = violatedUniqueIndex(error);
        if (index === 'events_code_key') throw codeTaken(code ?? '');
        if (index === 'events_venue_day_key' && venue) {
          throw venueUnavailable(venue, fields.startsAt);
        }
        throw error;
      }
    },

    // "Upcoming" means starting strictly after now (AMB-03).
    listUpcoming: () => events.listUpcoming(clock.now()),

    // Search is always restricted to upcoming events (AMB-04).
    search: (query) => events.search(query, clock.now()),

    async get(id) {
      const event = await events.findById(id);
      if (!event || event.deletedAt) throw eventNotFound();
      return event;
    },

    async update(id, { venue: choice, ...changes }) {
      const now = clock.now();
      if (changes.startsAt && changes.startsAt <= now) {
        throw fieldError('startsAt', 'must be in the future');
      }
      // Reserved codes (ADR-020): only the event's own generated code may be repeated.
      if (changes.code !== undefined && isReservedCode(changes.code)) {
        const current = await events.findById(id);
        if (current && current.code !== changes.code) {
          throw fieldError('code', RESERVED_CODE_MESSAGE);
        }
      }
      let venue: VenueRecord | undefined;
      try {
        // Deleted/started are checked by the UPDATE itself, so no check-then-act race.
        return await inTransaction(db, async (tx) => {
          if (choice) venue = await venues.resolveForEvent(tx, choice);
          return events.updateIfEditable(
            tx,
            id,
            venue ? { ...changes, venueId: venue.id } : changes,
            now,
          );
        });
      } catch (error) {
        const index = violatedUniqueIndex(error);
        if (index === 'events_code_key') throw codeTaken(changes.code ?? '');
        if (index === 'events_venue_day_key') {
          // The conflict concerns the event's resulting venue and date.
          const current = await events.findById(id);
          throw venueUnavailable(venue ?? current!.venue, changes.startsAt ?? current!.startsAt);
        }
        if (!isRecordNotFound(error)) throw error;
        const current = await events.findById(id);
        if (!current || current.deletedAt) throw eventNotFound();
        throw eventStarted('it can no longer be changed');
      }
    },

    // Soft delete (ADR-006): bookings stay confirmed, the code stays reserved, past events too.
    async remove(id) {
      if (!(await events.softDelete(id, clock.now()))) throw eventNotFound();
    },
  };
}
