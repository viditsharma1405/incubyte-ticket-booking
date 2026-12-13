import { Prisma } from '../../generated/prisma/client.js';
import type { Database } from '../../shared/db/prisma.js';
import { ANALYTICS_TIME_ZONE, type DateRange } from './analytics.dates.js';
import type { Granularity } from './analytics.schemas.js';

/** A resolved date range plus the optional event and venue filters. */
export interface AnalyticsScope extends DateRange {
  eventId?: string | undefined;
  venueId?: string | undefined;
}

/**
 * Read-only aggregates for admin analytics (ADR-026). Every query is parameterized
 * (Prisma.sql), aggregates in PostgreSQL and returns only totals; each block of a response
 * comes from one statement, so it reads one snapshot.
 *
 * Day D is [D 00:00, D+1 00:00) in India. The bounds are computed once per statement and the
 * raw timestamptz columns are compared with them, so range predicates can use indexes.
 *
 * Partial cancellation (ADR-027): a booking's cancelled part is cancelled_tickets at its
 * booking-time unit price, and its still-confirmed part is the rest, so the two always add up to
 * what was booked. Cancellations made are rows of booking_cancellations, by their own time.
 */
const lower = (s: DateRange) =>
  Prisma.sql`((${s.from}::date)::timestamp AT TIME ZONE ${ANALYTICS_TIME_ZONE})`;
const upper = (s: DateRange) =>
  Prisma.sql`((${s.to}::date + 1)::timestamp AT TIME ZONE ${ANALYTICS_TIME_ZONE})`;
const within = (column: Prisma.Sql, s: DateRange) =>
  Prisma.sql`(${column} >= ${lower(s)} AND ${column} < ${upper(s)})`;

/** The event/venue filter on the events row aliased `e`; null filters match everything. */
const matches = (s: AnalyticsScope) =>
  Prisma.sql`(${s.eventId ?? null}::uuid IS NULL OR e.id = ${s.eventId ?? null}::uuid)
         AND (${s.venueId ?? null}::uuid IS NULL OR e.venue_id = ${s.venueId ?? null}::uuid)`;

/** Money as an exact two-decimal string, computed in PostgreSQL. */
const money = (sum: Prisma.Sql) => Prisma.sql`coalesce(${sum}, 0)::numeric(18, 2)::text`;

type Count = number | bigint;
const toNumber = (value: Count | null) => Number(value ?? 0);

export interface Totals {
  count: number;
  tickets: number;
  value: string;
}

export interface OverviewRow {
  made: Totals;
  cancelled: Totals;
  stillConfirmed: Totals;
  cancellationsMade: Totals;
}

export interface EventPerformanceRow {
  id: string;
  code: string;
  name: string;
  venue: string;
  city: string;
  startsAt: Date;
  removed: boolean;
  bookings: number;
  tickets: number;
  grossValue: string;
  cancelledBookings: number;
  cancelledValue: string;
  confirmedTickets: number;
  seatsAvailable: number;
}

export interface TrendRow {
  start: string;
  end: string;
  made: Totals;
  cancelled: Totals;
}

export interface WaitlistRow {
  customersJoined: number;
  notificationsSent: number;
  bookedAfterNotification: number;
  windowsExpired: number;
  currentlyWaiting: number;
  adminsJoined: number;
}

export interface AnalyticsRepository {
  overview(scope: AnalyticsScope): Promise<OverviewRow>;
  events(scope: AnalyticsScope): Promise<EventPerformanceRow[]>;
  trends(scope: AnalyticsScope, granularity: Granularity): Promise<TrendRow[]>;
  waitlist(scope: AnalyticsScope): Promise<WaitlistRow>;
}

export function createAnalyticsRepository(db: Database): AnalyticsRepository {
  return {
    async overview(scope) {
      // Bookings made (booked_at) and cancellations made (cancelled_at): two cohorts, one snapshot.
      const rows = await db.$queryRaw<
        {
          made_count: Count;
          made_tickets: Count;
          made_value: string;
          cancelled_count: Count;
          cancelled_tickets: Count;
          cancelled_value: string;
          confirmed_count: Count;
          confirmed_tickets: Count;
          confirmed_value: string;
          cm_count: Count;
          cm_tickets: Count;
          cm_value: string;
        }[]
      >`
        WITH made AS (
          SELECT b.tickets, b.cancelled_tickets, b.unit_price, b.total_price, b.status
            FROM bookings b
            JOIN events e ON e.id = b.event_id
           WHERE ${within(Prisma.sql`b.booked_at`, scope)} AND ${matches(scope)}
        ), cancellations AS (
          SELECT c.tickets, b.unit_price * c.tickets AS value
            FROM booking_cancellations c
            JOIN bookings b ON b.id = c.booking_id
            JOIN events e ON e.id = b.event_id
           WHERE ${within(Prisma.sql`c.cancelled_at`, scope)} AND ${matches(scope)}
        )
        SELECT m.*, c.*
          FROM (SELECT count(*) AS made_count,
                       coalesce(sum(tickets), 0) AS made_tickets,
                       ${money(Prisma.sql`sum(total_price)`)} AS made_value,
                       count(*) FILTER (WHERE status = 'cancelled') AS cancelled_count,
                       coalesce(sum(cancelled_tickets), 0) AS cancelled_tickets,
                       ${money(Prisma.sql`sum(unit_price * cancelled_tickets)`)} AS cancelled_value,
                       count(*) FILTER (WHERE status = 'confirmed') AS confirmed_count,
                       coalesce(sum(tickets - cancelled_tickets), 0) AS confirmed_tickets,
                       ${money(Prisma.sql`sum(unit_price * (tickets - cancelled_tickets))`)} AS confirmed_value
                  FROM made) m,
               (SELECT count(*) AS cm_count,
                       coalesce(sum(tickets), 0) AS cm_tickets,
                       ${money(Prisma.sql`sum(value)`)} AS cm_value
                  FROM cancellations) c`;
      const r = rows[0]!;
      return {
        made: {
          count: toNumber(r.made_count),
          tickets: toNumber(r.made_tickets),
          value: r.made_value,
        },
        cancelled: {
          count: toNumber(r.cancelled_count),
          tickets: toNumber(r.cancelled_tickets),
          value: r.cancelled_value,
        },
        stillConfirmed: {
          count: toNumber(r.confirmed_count),
          tickets: toNumber(r.confirmed_tickets),
          value: r.confirmed_value,
        },
        cancellationsMade: {
          count: toNumber(r.cm_count),
          tickets: toNumber(r.cm_tickets),
          value: r.cm_value,
        },
      };
    },

    async events(scope) {
      // Listed: matching events with a booking made in the range or starting in it (AMB-38).
      // Confirmed tickets and seats are current, whatever the range (capacity, ADR-004); they are
      // summed in one grouped pass over the listed events' bookings, never per event.
      const rows = await db.$queryRaw<
        {
          id: string;
          code: string;
          name: string;
          venue: string;
          city: string;
          starts_at: Date;
          removed: boolean;
          bookings: Count;
          tickets: Count;
          gross_value: string;
          cancelled_bookings: Count;
          cancelled_value: string;
          confirmed_tickets: Count;
          seats_available: number;
        }[]
      >`
        WITH cohort AS (
          SELECT b.event_id,
                 count(*) AS bookings,
                 sum(b.tickets) AS tickets,
                 sum(b.total_price) AS gross_value,
                 count(*) FILTER (WHERE b.status = 'cancelled') AS cancelled_bookings,
                 sum(b.unit_price * b.cancelled_tickets) AS cancelled_value
            FROM bookings b
            JOIN events e ON e.id = b.event_id
           WHERE ${within(Prisma.sql`b.booked_at`, scope)} AND ${matches(scope)}
           GROUP BY b.event_id
        ), listed AS (
          SELECT e.id, e.code, e.name, e.venue_id, e.starts_at, e.deleted_at, e.seats_available
            FROM events e
            LEFT JOIN cohort c ON c.event_id = e.id
           WHERE ${matches(scope)}
             AND (c.event_id IS NOT NULL OR ${within(Prisma.sql`e.starts_at`, scope)})
        ), confirmed AS (
          SELECT cb.event_id, sum(cb.tickets - cb.cancelled_tickets) AS tickets
            FROM bookings cb
           WHERE cb.status = 'confirmed' AND cb.event_id IN (SELECT id FROM listed)
           GROUP BY cb.event_id
        )
        SELECT l.id::text AS id, l.code, l.name, v.name AS venue, v.city, l.starts_at,
               (l.deleted_at IS NOT NULL) AS removed,
               coalesce(c.bookings, 0) AS bookings,
               coalesce(c.tickets, 0) AS tickets,
               ${money(Prisma.sql`c.gross_value`)} AS gross_value,
               coalesce(c.cancelled_bookings, 0) AS cancelled_bookings,
               ${money(Prisma.sql`c.cancelled_value`)} AS cancelled_value,
               coalesce(k.tickets, 0) AS confirmed_tickets,
               l.seats_available
          FROM listed l
          JOIN venues v ON v.id = l.venue_id
          LEFT JOIN cohort c ON c.event_id = l.id
          LEFT JOIN confirmed k ON k.event_id = l.id
         ORDER BY l.starts_at, l.code`;
      return rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        venue: r.venue,
        city: r.city,
        startsAt: r.starts_at,
        removed: r.removed,
        bookings: toNumber(r.bookings),
        tickets: toNumber(r.tickets),
        grossValue: r.gross_value,
        cancelledBookings: toNumber(r.cancelled_bookings),
        cancelledValue: r.cancelled_value,
        confirmedTickets: toNumber(r.confirmed_tickets),
        seatsAvailable: r.seats_available,
      }));
    },

    async trends(scope, granularity) {
      // Buckets start on the India day, ISO week (Monday) or month; generate_series zero-fills;
      // the first and last bucket are clipped to the range (AMB-41).
      const step = `1 ${granularity}`;
      const bucketOf = (column: Prisma.Sql) =>
        Prisma.sql`date_trunc(${granularity}, ${column} AT TIME ZONE ${ANALYTICS_TIME_ZONE})::date`;
      const rows = await db.$queryRaw<
        {
          start: string;
          end: string;
          made_count: Count;
          made_tickets: Count;
          made_value: string;
          cancelled_count: Count;
          cancelled_tickets: Count;
          cancelled_value: string;
        }[]
      >`
        WITH buckets AS (
          SELECT series::date AS bucket
            FROM generate_series(date_trunc(${granularity}, (${scope.from}::date)::timestamp),
                                 (${scope.to}::date)::timestamp,
                                 ${step}::interval) AS series
        ), made AS (
          SELECT ${bucketOf(Prisma.sql`b.booked_at`)} AS bucket,
                 count(*) AS n, sum(b.tickets) AS tickets, sum(b.total_price) AS value
            FROM bookings b
            JOIN events e ON e.id = b.event_id
           WHERE ${within(Prisma.sql`b.booked_at`, scope)} AND ${matches(scope)}
           GROUP BY 1
        ), cancelled AS (
          SELECT ${bucketOf(Prisma.sql`c.cancelled_at`)} AS bucket,
                 count(*) AS n, sum(c.tickets) AS tickets, sum(b.unit_price * c.tickets) AS value
            FROM booking_cancellations c
            JOIN bookings b ON b.id = c.booking_id
            JOIN events e ON e.id = b.event_id
           WHERE ${within(Prisma.sql`c.cancelled_at`, scope)} AND ${matches(scope)}
           GROUP BY 1
        )
        SELECT to_char(greatest(k.bucket, ${scope.from}::date), 'YYYY-MM-DD') AS start,
               to_char(least((k.bucket + ${step}::interval)::date - 1, ${scope.to}::date), 'YYYY-MM-DD') AS "end",
               coalesce(m.n, 0) AS made_count,
               coalesce(m.tickets, 0) AS made_tickets,
               ${money(Prisma.sql`m.value`)} AS made_value,
               coalesce(c.n, 0) AS cancelled_count,
               coalesce(c.tickets, 0) AS cancelled_tickets,
               ${money(Prisma.sql`c.value`)} AS cancelled_value
          FROM buckets k
          LEFT JOIN made m ON m.bucket = k.bucket
          LEFT JOIN cancelled c ON c.bucket = k.bucket
         ORDER BY k.bucket`;
      return rows.map((r) => ({
        start: r.start,
        end: r.end,
        made: {
          count: toNumber(r.made_count),
          tickets: toNumber(r.made_tickets),
          value: r.made_value,
        },
        cancelled: {
          count: toNumber(r.cancelled_count),
          tickets: toNumber(r.cancelled_tickets),
          value: r.cancelled_value,
        },
      }));
    },

    async waitlist(scope) {
      // Customers vs admins by the account's current role (AMB-40). "Sent" means the Phase 11
      // availability email reached status sent; no other notification kind exists.
      const notifiedInRange = within(Prisma.sql`w.notified_at`, scope);
      const joinedInRange = within(Prisma.sql`w.joined_at`, scope);
      const rows = await db.$queryRaw<
        {
          customers_joined: Count;
          notifications_sent: Count;
          booked_after_notification: Count;
          windows_expired: Count;
          currently_waiting: Count;
          admins_joined: Count;
        }[]
      >`
        SELECT count(*) FILTER (WHERE u.role = 'user' AND ${joinedInRange}) AS customers_joined,
               count(*) FILTER (WHERE u.role = 'user' AND ${notifiedInRange}
                                  AND sent.waitlist_entry_id IS NOT NULL) AS notifications_sent,
               count(*) FILTER (WHERE u.role = 'user' AND ${notifiedInRange}
                                  AND sent.waitlist_entry_id IS NOT NULL
                                  AND w.status = 'booked') AS booked_after_notification,
               count(*) FILTER (WHERE u.role = 'user' AND ${notifiedInRange}
                                  AND w.status = 'expired') AS windows_expired,
               count(*) FILTER (WHERE u.role = 'user' AND w.status = 'waiting') AS currently_waiting,
               count(*) FILTER (WHERE u.role = 'admin' AND ${joinedInRange}) AS admins_joined
          FROM waitlist_entries w
          JOIN users u ON u.id = w.user_id
          JOIN events e ON e.id = w.event_id
          LEFT JOIN (SELECT DISTINCT o.waitlist_entry_id
                       FROM notification_outbox o
                      WHERE o.kind = 'waitlist_tickets_available' AND o.status = 'sent') sent
                 ON sent.waitlist_entry_id = w.id
         WHERE ${matches(scope)}`;
      const r = rows[0]!;
      return {
        customersJoined: toNumber(r.customers_joined),
        notificationsSent: toNumber(r.notifications_sent),
        bookedAfterNotification: toNumber(r.booked_after_notification),
        windowsExpired: toNumber(r.windows_expired),
        currentlyWaiting: toNumber(r.currently_waiting),
        adminsJoined: toNumber(r.admins_joined),
      };
    },
  };
}
