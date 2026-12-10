import { z } from 'zod';
import { EventCategory } from '../../generated/prisma/enums.js';
import { moneySchema } from '../../shared/money/money.js';

const text = (max: number) =>
  z
    .string({ error: (issue) => (issue.input === undefined ? 'is required' : 'must be a string') })
    .trim()
    .min(1, 'must not be blank')
    .max(max, `must be at most ${max} characters`);

const code = z
  .string({ error: (issue) => (issue.input === undefined ? 'is required' : 'must be a string') })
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

const seats = (max: number) =>
  z
    .number({ error: 'must be a whole number' })
    .int('must be a whole number')
    .min(0, 'must be at least 0')
    .max(max, `must be at most ${max}`);

export function createEventSchema(maxSeatsPerEvent: number) {
  return z.object({
    code,
    name: text(150),
    venue: text(150),
    category,
    startsAt: dateTime,
    ticketPrice: moneySchema,
    seatsAvailable: seats(maxSeatsPerEvent),
  });
}

export type CreateEventInput = z.output<ReturnType<typeof createEventSchema>>;

const editableFields = {
  code,
  name: text(150),
  venue: text(150),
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
  .transform(({ seatsAvailable: _ignored, ...changes }) => changes);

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
