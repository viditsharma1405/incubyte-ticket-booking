import { z } from 'zod';
import { requiredString } from '../../shared/http/validation.js';
import { isCalendarDate } from './analytics.dates.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An India calendar date, YYYY-MM-DD (AMB-35). */
const calendarDate = requiredString().refine(isCalendarDate, 'must be a date written YYYY-MM-DD');
const id = requiredString().regex(UUID, 'must be a UUID');

/** Query parameters shared by every analytics endpoint (api-design 7d). */
export const analyticsQuerySchema = z.object({
  from: calendarDate.optional(),
  to: calendarDate.optional(),
  eventId: id.optional(),
  venueId: id.optional(),
});

export const GRANULARITIES = ['day', 'week', 'month'] as const;
export type Granularity = (typeof GRANULARITIES)[number];

export const trendsQuerySchema = analyticsQuerySchema.extend({
  granularity: z
    .enum(GRANULARITIES, { error: `must be one of ${GRANULARITIES.join(', ')}` })
    .default('day'),
});

export type AnalyticsQuery = z.output<typeof analyticsQuerySchema>;
export type TrendsQuery = z.output<typeof trendsQuerySchema>;
