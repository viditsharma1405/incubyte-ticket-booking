import { z } from 'zod';
import { isoDateTime, requiredString } from '../../shared/http/validation.js';
import { normaliseVenueText } from './venues.rules.js';

const venueText = (max: number) =>
  requiredString()
    .transform(normaliseVenueText)
    .pipe(z.string().min(1, 'must not be blank').max(max, `must be at most ${max} characters`));

/** "Other – Add a new venue": saved with the event, or reused if it already exists. */
export const newVenueSchema = z.object(
  { name: venueText(150), city: venueText(80) },
  { error: 'must be an object with name and city' },
);
export type NewVenueInput = z.output<typeof newVenueSchema>;

export const venueIdSchema = z.uuid({ error: 'must be a venue id (UUID)' });

/** An event's venue: a listed or saved venue by id, or a new one. */
export type VenueChoice = { venueId: string } | { newVenue: NewVenueInput };

/** GET /api/venues: occupancy on the India date of startsAt, ignoring the event being edited. */
export const listVenuesQuerySchema = z.object({
  startsAt: isoDateTime.optional(),
  excludeEventId: z.uuid({ error: 'must be an event id (UUID)' }).optional(),
});
export type ListVenuesQuery = z.output<typeof listVenuesQuerySchema>;
