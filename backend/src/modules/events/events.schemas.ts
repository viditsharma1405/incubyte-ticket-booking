import { z } from 'zod';
import { EventCategory } from '../../generated/prisma/enums.js';
import { requiredString, wholeNumber } from '../../shared/http/validation.js';
import { moneySchema } from '../../shared/money/money.js';
import { newVenueSchema, venueIdSchema, type VenueChoice } from '../venues/index.js';

const text = (max: number) =>
  requiredString().trim().min(1, 'must not be blank').max(max, `must be at most ${max} characters`);

const code = requiredString()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{2,30}$/, 'must be 2-30 letters, digits or hyphens');

const category = z.enum(Object.values(EventCategory), {
  error: `must be one of ${Object.values(EventCategory).join(', ')}`,
});

/** ISO 8601 date-time with an explicit offset or Z (AMB-10); "after now" is checked by the service. */
export const dateTime = z.iso
  .datetime({ offset: true, error: 'must be an ISO 8601 date-time with a time zone' })
  .transform((value) => new Date(value));

/** The venue of a new event: exactly one of venueId and newVenue (ADR-019). */
const venueChoice = z
  .object({ venueId: venueIdSchema.optional(), newVenue: newVenueSchema.optional() })
  .superRefine((input, ctx) => {
    if (input.venueId === undefined && input.newVenue === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['venueId'],
        message: 'is required (or give newVenue)',
      });
    }
    if (input.venueId !== undefined && input.newVenue !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['venueId'],
        message: 'give either venueId or newVenue',
      });
    }
  })
  .transform(({ venueId, newVenue }): VenueChoice =>
    venueId !== undefined ? { venueId } : { newVenue: newVenue! },
  );

export function createEventSchema(maxSeatsPerEvent: number) {
  // An intersection, so a missing venue is reported together with every other invalid field.
  return z
    .object({
      code,
      name: text(150),
      category,
      startsAt: dateTime,
      ticketPrice: moneySchema,
      seatsAvailable: wholeNumber(0, maxSeatsPerEvent),
    })
    .and(venueChoice.transform((venue) => ({ venue })));
}

export type CreateEventInput = z.output<ReturnType<typeof createEventSchema>>;

const editableFields = {
  code,
  name: text(150),
  venueId: venueIdSchema,
  newVenue: newVenueSchema,
  category,
  startsAt: dateTime,
  ticketPrice: moneySchema,
};

/** PUT body: any non-empty subset of the editable fields (AMB-21). Seats are not editable here. */
export const updateEventSchema = z
  .object({ ...editableFields, seatsAvailable: z.unknown() })
  .partial()
  .superRefine((input, ctx) => {
    if (input.seatsAvailable !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['seatsAvailable'],
        message: 'cannot be changed here; use POST /api/events/:id/add-seats',
      });
      return; // the seats message is the useful one; don't also say "no fields"
    }
    if (input.venueId !== undefined && input.newVenue !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['venueId'],
        message: 'give either venueId or newVenue',
      });
    }
    if (
      Object.keys(editableFields).every((key) => input[key as keyof typeof input] === undefined)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message: 'must contain at least one field to update',
      });
    }
  })
  .transform(({ seatsAvailable: _ignored, venueId, newVenue, ...changes }) => ({
    ...changes,
    ...(venueId !== undefined ? { venue: { venueId } as VenueChoice } : {}),
    ...(newVenue !== undefined ? { venue: { newVenue } as VenueChoice } : {}),
  }));

export type UpdateEventInput = z.output<typeof updateEventSchema>;

/** Query parameters of GET /api/events/search; all optional and combined with AND. */
export const searchEventsSchema = z
  .object({
    name: text(150).optional(),
    venue: text(150).optional(),
    category: category.optional(),
    from: dateTime.optional(),
    to: dateTime.optional(),
    minPrice: moneySchema.optional(),
    maxPrice: moneySchema.optional(),
  })
  .superRefine((query, ctx) => {
    if (query.from && query.to && query.from > query.to) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'must not be before from' });
    }
    if (query.minPrice && query.maxPrice && Number(query.minPrice) > Number(query.maxPrice)) {
      ctx.addIssue({ code: 'custom', path: ['maxPrice'], message: 'must not be below minPrice' });
    }
  });

export type SearchEventsQuery = z.output<typeof searchEventsSchema>;
