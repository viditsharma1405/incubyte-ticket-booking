import { apiRequest } from './client';

/** Admin analytics (api-design 7d, ADR-026). Values are booking value, never revenue. */

export interface AnalyticsFilters {
  /** First India day, inclusive (YYYY-MM-DD). */
  from: string;
  /** Last India day, inclusive (YYYY-MM-DD). */
  to: string;
  eventId?: string | undefined;
  venueId?: string | undefined;
}

export type Granularity = 'day' | 'week' | 'month';

export interface AnalyticsRange {
  from: string;
  to: string;
  timeZone: string;
}

export interface BookingTotals {
  bookings: number;
  tickets: number;
  value: string;
}

export interface CancellationTotals {
  cancellations: number;
  tickets: number;
  value: string;
}

export interface AnalyticsOverview {
  range: AnalyticsRange;
  bookingsMade: {
    basis: 'booked_at';
    bookings: number;
    tickets: number;
    grossValue: string;
    cancelled: BookingTotals;
    stillConfirmed: BookingTotals;
    netValue: string;
    cancellationRate: number | null;
  };
  cancellationsMade: { basis: 'cancelled_at' } & CancellationTotals;
}

export interface EventPerformance {
  id: string;
  code: string;
  name: string;
  venue: string;
  city: string;
  startsAt: string;
  removed: boolean;
  bookings: number;
  tickets: number;
  grossValue: string;
  cancelledBookings: number;
  cancelledValue: string;
  confirmedTickets: number;
  capacity: number;
  occupancy: number | null;
}

export interface TrendBucket {
  start: string;
  end: string;
  bookingsMade: BookingTotals;
  cancellationsMade: CancellationTotals;
}

export interface AnalyticsTrends {
  range: AnalyticsRange;
  granularity: Granularity;
  buckets: TrendBucket[];
}

export interface WaitlistAnalytics {
  range: AnalyticsRange;
  customers: {
    joined: number;
    notificationsSent: number;
    bookedAfterNotification: number;
    windowsExpired: number;
    currentlyWaiting: number;
    conversionRate: number | null;
  };
  admins: { joined: number };
}

function query(filters: AnalyticsFilters, extra: Record<string, string> = {}) {
  const params = new URLSearchParams({ from: filters.from, to: filters.to, ...extra });
  if (filters.eventId) params.set('eventId', filters.eventId);
  if (filters.venueId) params.set('venueId', filters.venueId);
  return params.toString();
}

export function getAnalyticsOverview(filters: AnalyticsFilters) {
  return apiRequest<AnalyticsOverview>(`/api/admin/analytics/overview?${query(filters)}`);
}

export function getEventPerformance(filters: AnalyticsFilters) {
  return apiRequest<{ range: AnalyticsRange; events: EventPerformance[] }>(
    `/api/admin/analytics/events?${query(filters)}`,
  );
}

export function getAnalyticsTrends(filters: AnalyticsFilters, granularity: Granularity) {
  return apiRequest<AnalyticsTrends>(
    `/api/admin/analytics/trends?${query(filters, { granularity })}`,
  );
}

export function getWaitlistAnalytics(filters: AnalyticsFilters) {
  return apiRequest<WaitlistAnalytics>(`/api/admin/analytics/waitlist?${query(filters)}`);
}
