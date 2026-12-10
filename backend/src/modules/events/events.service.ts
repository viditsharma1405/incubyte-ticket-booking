import type { Clock } from '../../shared/clock/clock.js';
import { isRecordNotFound, isUniqueViolation } from '../../shared/db/errors.js';
import { AppError } from '../../shared/errors/app-error.js';
import { eventNotFound, eventStarted } from '../../shared/errors/event-errors.js';
import { fieldError } from '../../shared/http/validation.js';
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

export function createEventsService({
  events,
  clock,
}: {
  events: EventsRepository;
  clock: Clock;
}): EventsService {
  return {
    async create(input) {
      // Events must start in the future (AMB-09); "now" is the application clock (ADR-012).
      if (input.startsAt <= clock.now()) throw fieldError('startsAt', 'must be in the future');
      try {
        return await events.create(input);
      } catch (error) {
        // The full unique index also covers deleted events and concurrent creates.
        if (isUniqueViolation(error)) throw codeTaken(input.code);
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

    async update(id, changes) {
      const now = clock.now();
      if (changes.startsAt && changes.startsAt <= now) {
        throw fieldError('startsAt', 'must be in the future');
      }
      try {
        // Deleted/started are checked by the UPDATE itself, so no check-then-act race.
        return await events.updateIfEditable(id, changes, now);
      } catch (error) {
        if (isUniqueViolation(error)) throw codeTaken(changes.code ?? '');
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
