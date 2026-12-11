import type { Transaction } from '../../shared/db/transaction.js';
import { fieldError } from '../../shared/http/validation.js';
import type { VenueRecord, VenuesRepository } from './venues.repository.js';
import type { VenueChoice } from './venues.schemas.js';

export interface VenuesService {
  /**
   * The venue an event will use, inside the event's transaction: an existing active venue, or a
   * new one saved for reuse (rolled back with the event). Inactive venues cannot be chosen.
   */
  resolveForEvent(tx: Transaction, choice: VenueChoice): Promise<VenueRecord>;
}

export function createVenuesService({ venues }: { venues: VenuesRepository }): VenuesService {
  return {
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
