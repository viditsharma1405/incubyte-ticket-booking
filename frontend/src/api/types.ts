/*
 * Response and request shapes of the backend API (docs/api-design.md §2). Amounts are strings
 * with two decimals, exactly as the server sends them; timestamps are ISO 8601 strings.
 */

export type Role = 'user' | 'admin';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
}

export interface Session {
  user: User;
  expiresAt: string;
}

export const EVENT_CATEGORIES = ['concert', 'conference', 'sports', 'theatre'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

/** An event as the API returns it. (Named to avoid clashing with the DOM's Event.) */
export interface TicketEvent {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  ticketPrice: string;
  seatsAvailable: number;
  createdAt: string;
  updatedAt: string;
}

export interface EventInput {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  ticketPrice: string;
  seatsAvailable: number;
}

/** PUT body: seats change only through add-seats (AMB-12). */
export type EventChanges = Partial<Omit<EventInput, 'seatsAvailable'>>;

export interface EventFilters {
  name?: string;
  venue?: string;
  category?: string;
  from?: string;
  to?: string;
  minPrice?: string;
  maxPrice?: string;
}

export type BookingStatus = 'confirmed' | 'cancelled';

export interface Booking {
  id: string;
  tickets: number;
  unitPrice: string;
  totalPrice: string;
  status: BookingStatus;
  bookedAt: string;
  cancelledAt: string | null;
  /** Server-computed: confirmed and the event has not started. */
  cancellable: boolean;
  event: {
    id: string;
    code: string;
    name: string;
    venue: string;
    category: EventCategory;
    startsAt: string;
    /** The event was deleted by an admin; the booking stays (ADR-006). */
    removed: boolean;
  };
}
