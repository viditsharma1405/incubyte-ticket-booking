import type { Transaction } from '../../shared/db/transaction.js';
import { fieldError } from '../../shared/http/validation.js';
import type { Database } from '../../shared/db/prisma.js';
import type { VenueOption, VenueRecord, VenuesRepository } from './venues.repository.js';
import type { ListVenuesQuery, VenueChoice } from './venues.schemas.js';

export interface VenuesService {
  /** The admin form's options: active venues, occupied ones marked (ADR-019). */
  list(query: ListVenuesQuery): Promise<VenueOption[]>;
  /**
   * The venue an event will use, inside the event's transaction: an existing active venue, or a
   * new one saved for reuse (rolled back with the event). Inactive venues cannot be chosen.
   */
  resolveForEvent(tx: Transaction, choice: VenueChoice): Promise<VenueRecord>;
}

export function createVenuesService({
  db,
  venues,
}: {
  db: Database;
  venues: VenuesRepository;
}): VenuesService {
  return {
    list: ({ startsAt, excludeEventId }) => venues.listActive(db, startsAt, excludeEventId),

    async resolveForEvent(tx, choice) {
      if ('venueId' in choice) {
        const venue = await venues.findById(tx, choice.venueId);
        if (!venue?.isActive) throw fieldError('venueId', 'must be an active venue');
        return venue;
      }
      const venue = await venues.findOrCreate(tx, choice.newVenue);
      if (!venue.isActive) throw fieldError('newVenue', 'matches a venue that is no longer active');
      return venue;
    },
  };
}
