import type { Clock } from '../../shared/clock/clock.js';
import { ANALYTICS_TIME_ZONE, resolveRange, type DateRange } from './analytics.dates.js';
import type { AnalyticsRepository, AnalyticsScope, Totals } from './analytics.repository.js';
import type { AnalyticsQuery, TrendsQuery } from './analytics.schemas.js';

/** part / whole x 100, rounded half up to one decimal; null when whole is 0 (AMB-42). */
export function percentage(part: number, whole: number): number | null {
  if (whole === 0) return null;
  return Math.round((part * 1000) / whole) / 10;
}

const rangeOf = ({ from, to }: DateRange) => ({ from, to, timeZone: ANALYTICS_TIME_ZONE });
const bookingTotals = (t: Totals) => ({ bookings: t.count, tickets: t.tickets, value: t.value });
const cancellationTotals = (t: Totals) => ({
  cancellations: t.count,
  tickets: t.tickets,
  value: t.value,
});

/**
 * Admin analytics (ADR-026): booking value, never revenue. Resolves the India date range and
 * shapes the repository's aggregates; all arithmetic on money happens in PostgreSQL.
 */
export function createAnalyticsService({
  analytics,
  clock,
  maxRangeDays,
}: {
  analytics: AnalyticsRepository;
  clock: Clock;
  maxRangeDays: number;
}) {
  const scopeOf = (query: AnalyticsQuery): AnalyticsScope => ({
    ...resolveRange(query, clock.now(), maxRangeDays),
    eventId: query.eventId,
    venueId: query.venueId,
  });

  return {
    async overview(query: AnalyticsQuery) {
      const scope = scopeOf(query);
      const row = await analytics.overview(scope);
      return {
        range: rangeOf(scope),
        bookingsMade: {
          basis: 'booked_at',
          bookings: row.made.count,
          tickets: row.made.tickets,
          grossValue: row.made.value,
          cancelled: bookingTotals(row.cancelled),
          stillConfirmed: bookingTotals(row.stillConfirmed),
          // Gross minus the value of this cohort's cancelled bookings (BR-28).
          netValue: row.stillConfirmed.value,
          cancellationRate: percentage(row.cancelled.count, row.made.count),
        },
        cancellationsMade: { basis: 'cancelled_at', ...cancellationTotals(row.cancellationsMade) },
      };
    },

    async events(query: AnalyticsQuery) {
      const scope = scopeOf(query);
      const rows = await analytics.events(scope);
      return {
        range: rangeOf(scope),
        events: rows.map(({ seatsAvailable, startsAt, ...row }) => {
          const capacity = seatsAvailable + row.confirmedTickets;
          return {
            ...row,
            startsAt: startsAt.toISOString(),
            capacity,
            occupancy: percentage(row.confirmedTickets, capacity),
          };
        }),
      };
    },

    async trends(query: TrendsQuery) {
      const scope = scopeOf(query);
      const rows = await analytics.trends(scope, query.granularity);
      return {
        range: rangeOf(scope),
        granularity: query.granularity,
        buckets: rows.map((row) => ({
          start: row.start,
          end: row.end,
          bookingsMade: bookingTotals(row.made),
          cancellationsMade: cancellationTotals(row.cancelled),
        })),
      };
    },

    async waitlist(query: AnalyticsQuery) {
      const scope = scopeOf(query);
      const row = await analytics.waitlist(scope);
      return {
        range: rangeOf(scope),
        customers: {
          joined: row.customersJoined,
          notificationsSent: row.notificationsSent,
          bookedAfterNotification: row.bookedAfterNotification,
          windowsExpired: row.windowsExpired,
          currentlyWaiting: row.currentlyWaiting,
          conversionRate: percentage(row.bookedAfterNotification, row.notificationsSent),
        },
        admins: { joined: row.adminsJoined },
      };
    },
  };
}

export type AnalyticsService = ReturnType<typeof createAnalyticsService>;
