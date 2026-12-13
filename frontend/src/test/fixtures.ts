import type { WaitlistEntry, Booking, Session, TicketEvent, User } from '../api/types';

/** Builders for API responses in component tests (shapes from api-design §2). */

export const NOW = new Date('2027-01-15T10:00:00.000Z');

export function aUser(overrides: Partial<User> = {}): User {
  return {
    id: 'u-1',
    name: 'Asha Rao',
    email: 'asha@example.com',
    role: 'user',
    createdAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

export const anAdmin = (overrides: Partial<User> = {}) =>
  aUser({ id: 'a-1', name: 'Admin', email: 'admin@example.com', role: 'admin', ...overrides });

export const aSession = (user: User = aUser()): Session => ({
  user,
  expiresAt: '2027-01-15T11:00:00.000Z',
});

let eventCounter = 0;
export function anEvent(overrides: Partial<TicketEvent> = {}): TicketEvent {
  eventCounter += 1;
  return {
    id: `e-${eventCounter}`,
    code: `EVT-${eventCounter}`,
    name: `Event ${eventCounter}`,
    venueId: 'v-city-arena',
    venue: 'City Arena',
    city: 'Mumbai',
    category: 'concert',
    startsAt: '2027-03-01T14:00:00.000Z',
    ticketPrice: '49.90',
    seatsAvailable: 120,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

export function aBooking(
  overrides: Partial<Booking> = {},
  event: Partial<Booking['event']> = {},
): Booking {
  return {
    id: 'b-1',
    tickets: 2,
    unitPrice: '49.90',
    totalPrice: '99.80',
    status: 'confirmed',
    bookedAt: '2027-01-10T09:00:00.000Z',
    cancelledAt: null,
    cancellable: true,
    // Nothing cancelled unless a test says so: confirmed = as booked.
    cancelledTickets: 0,
    confirmedTickets: overrides.tickets ?? 2,
    confirmedTotal: overrides.totalPrice ?? '99.80',
    cancellations: [],
    event: {
      id: 'e-1',
      code: 'ROCK-2027',
      name: 'Rock Night',
      venue: 'City Arena',
      city: 'Mumbai',
      category: 'concert',
      startsAt: '2027-03-01T14:00:00.000Z',
      removed: false,
      ...event,
    },
    ...overrides,
  };
}

export function aWaitlistEntry(
  overrides: Partial<WaitlistEntry> = {},
  event: Partial<WaitlistEntry['event']> = {},
): WaitlistEntry {
  return {
    id: 'w-1',
    status: 'waiting',
    position: 3,
    notificationEligible: true,
    joinedAt: '2027-01-14T09:00:00.000Z',
    notifiedAt: null,
    notificationExpiresAt: null,
    event: {
      id: 'e-1',
      code: 'ROCK-2027',
      name: 'Rock Night',
      venue: 'City Arena',
      city: 'Mumbai',
      category: 'concert',
      startsAt: '2027-03-01T14:00:00.000Z',
      removed: false,
      ...event,
    },
    ...overrides,
  };
}
