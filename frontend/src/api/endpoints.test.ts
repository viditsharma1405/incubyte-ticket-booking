import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAnalyticsOverview,
  getAnalyticsTrends,
  getEventPerformance,
  getWaitlistAnalytics,
} from './analytics';
import { cancelBooking, createBooking, getMyBookings } from './bookings';
import { apiRequest } from './client';
import {
  addSeats,
  createEvent,
  deleteEvent,
  getEvent,
  listEvents,
  searchEvents,
  updateEvent,
} from './events';
import { getCurrentSession, login, logout, register } from './auth';
import { listVenues } from './venues';
import { getMyWaitlist, joinWaitlist, leaveWaitlist } from './waitlist';

vi.mock('./client', () => ({ apiRequest: vi.fn() }));

const request = vi.mocked(apiRequest);

beforeEach(() => {
  request.mockResolvedValue(undefined);
});

describe('endpoint functions use the documented API contract (api-design.md)', () => {
  it('auth', async () => {
    await register({ name: 'Asha', email: 'a@example.com', password: 'secret123' });
    await login({ email: 'a@example.com', password: 'secret123' });
    await getCurrentSession();
    await logout();

    expect(request.mock.calls).toEqual([
      [
        '/api/auth/register',
        { method: 'POST', body: { name: 'Asha', email: 'a@example.com', password: 'secret123' } },
      ],
      [
        '/api/auth/login',
        { method: 'POST', body: { email: 'a@example.com', password: 'secret123' } },
      ],
      ['/api/auth/me'],
      ['/api/auth/logout', { method: 'POST' }],
    ]);
  });

  it('events', async () => {
    const input = {
      code: 'ROCK',
      name: 'Rock',
      venueId: 'v1',
      category: 'concert' as const,
      startsAt: '2027-03-01T14:00:00.000Z',
      ticketPrice: '10.00',
      seatsAvailable: 5,
    };
    await listEvents();
    await getEvent('e1');
    await createEvent(input);
    await updateEvent('e1', { name: 'New' });
    await deleteEvent('e1');
    await addSeats('e1', 20);
    await createEvent({ ...input, venueId: undefined, newVenue: { name: 'Hall', city: 'Pune' } });

    expect(request.mock.calls).toEqual([
      ['/api/events'],
      ['/api/events/e1'],
      ['/api/events', { method: 'POST', body: input }],
      ['/api/events/e1', { method: 'PUT', body: { name: 'New' } }],
      ['/api/events/e1', { method: 'DELETE' }],
      ['/api/events/e1/add-seats', { method: 'POST', body: { seats: 20 } }],
      [
        '/api/events',
        {
          method: 'POST',
          body: { ...input, venueId: undefined, newVenue: { name: 'Hall', city: 'Pune' } },
        },
      ],
    ]);
  });

  it('venues: the admin picker, with occupancy for a date (ADR-019)', async () => {
    await listVenues();
    await listVenues({ startsAt: '2027-03-01T14:00:00.000Z', excludeEventId: 'e1' });

    expect(request.mock.calls).toEqual([
      ['/api/venues'],
      ['/api/venues?startsAt=2027-03-01T14%3A00%3A00.000Z&excludeEventId=e1'],
    ]);
  });

  it('search sends only the filters that are set, URL-encoded', async () => {
    await searchEvents({ name: 'rock & roll', category: 'concert', minPrice: '', venue: '  ' });

    expect(request).toHaveBeenCalledWith('/api/events/search?name=rock+%26+roll&category=concert');
  });

  it('bookings', async () => {
    await createBooking('e1', 3);
    await getMyBookings();
    await cancelBooking('b1');
    await cancelBooking('b1', 2);

    expect(request.mock.calls).toEqual([
      ['/api/events/e1/book', { method: 'POST', body: { tickets: 3 } }],
      ['/api/bookings/me'],
      ['/api/bookings/b1/cancel', { method: 'POST' }],
      // Partial cancellation (ADR-027)
      ['/api/bookings/b1/cancel', { method: 'POST', body: { tickets: 2 } }],
    ]);
  });

  it('waitlist (endpoints 18-20)', async () => {
    await joinWaitlist('e/1');
    await getMyWaitlist();
    await leaveWaitlist('w1');

    expect(request.mock.calls).toEqual([
      ['/api/events/e%2F1/waitlist', { method: 'POST' }],
      ['/api/waitlist/me'],
      ['/api/waitlist/w1', { method: 'DELETE' }],
    ]);
  });

  it('admin analytics (endpoints 21-24): dates always sent, filters only when set', async () => {
    const range = { from: '2026-12-01', to: '2026-12-10' };
    await getAnalyticsOverview(range);
    await getEventPerformance({ ...range, eventId: 'e1' });
    await getAnalyticsTrends({ ...range, venueId: 'v1' }, 'week');
    await getWaitlistAnalytics({ ...range, eventId: 'e1', venueId: 'v1' });

    expect(request.mock.calls).toEqual([
      ['/api/admin/analytics/overview?from=2026-12-01&to=2026-12-10'],
      ['/api/admin/analytics/events?from=2026-12-01&to=2026-12-10&eventId=e1'],
      ['/api/admin/analytics/trends?from=2026-12-01&to=2026-12-10&granularity=week&venueId=v1'],
      ['/api/admin/analytics/waitlist?from=2026-12-01&to=2026-12-10&eventId=e1&venueId=v1'],
    ]);
  });

  it('escapes ids in paths', async () => {
    await getEvent('a/b');

    expect(request).toHaveBeenCalledWith('/api/events/a%2Fb');
  });
});
