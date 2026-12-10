import { beforeEach, describe, expect, it, vi } from 'vitest';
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

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  apiRequest: vi.fn(),
}));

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
      venue: 'Hall',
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

    expect(request.mock.calls).toEqual([
      ['/api/events'],
      ['/api/events/e1'],
      ['/api/events', { method: 'POST', body: input }],
      ['/api/events/e1', { method: 'PUT', body: { name: 'New' } }],
      ['/api/events/e1', { method: 'DELETE' }],
      ['/api/events/e1/add-seats', { method: 'POST', body: { seats: 20 } }],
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

    expect(request.mock.calls).toEqual([
      ['/api/events/e1/book', { method: 'POST', body: { tickets: 3 } }],
      ['/api/bookings/me'],
      ['/api/bookings/b1/cancel', { method: 'POST' }],
    ]);
  });

  it('escapes ids in paths', async () => {
    await getEvent('a/b');

    expect(request).toHaveBeenCalledWith('/api/events/a%2Fb');
  });
});
