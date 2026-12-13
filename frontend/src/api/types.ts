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
  venueId: string;
  /** The venue's name; shown with `city`, which tells apart venues with the same name. */
  venue: string;
  city: string;
  category: EventCategory;
  startsAt: string;
  ticketPrice: string;
  seatsAvailable: number;
  createdAt: string;
  updatedAt: string;
}

/** A venue added from the event form ("Other"), saved with the event (ADR-019). */
export interface NewVenue {
  name: string;
  city: string;
}

/** An option of the admin venue picker (GET /api/venues). */
export interface VenueOption {
  id: string;
  name: string;
  city: string;
  /** Another active event is at this venue on the asked date (in India). */
  occupied: boolean;
}

/** Exactly one of venueId and newVenue is sent. Without a code the server assigns one (ADR-020). */
export interface EventInput {
  code?: string | undefined;
  name: string;
  venueId?: string | undefined;
  newVenue?: NewVenue | undefined;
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
  /** Partial cancellation (ADR-027): tickets/unitPrice/totalPrice stay as booked. */
  cancelledTickets: number;
  confirmedTickets: number;
  /** Unit price × confirmed tickets, two decimals. */
  confirmedTotal: string;
  /** Every cancellation, oldest first. */
  cancellations: { tickets: number; value: string; cancelledAt: string }[];
  event: {
    id: string;
    code: string;
    name: string;
    venue: string;
    city: string;
    category: EventCategory;
    startsAt: string;
    /** The event was deleted by an admin; the booking stays (ADR-006). */
    removed: boolean;
  };
}

/** Waitlist entry statuses (ADR-024); booked, expired, left and closed are final. */
export type WaitlistStatus = 'waiting' | 'notified' | 'booked' | 'expired' | 'left' | 'closed';

/** A waitlist entry (api-design 7c). Joining holds no ticket: it only orders notifications. */
export interface WaitlistEntry {
  id: string;
  status: WaitlistStatus;
  /** Place among waiting customers; null for admins and for entries no longer waiting. */
  position: number | null;
  /** False for admin accounts: they can't book, so they are never notified. */
  notificationEligible: boolean;
  joinedAt: string;
  notifiedAt: string | null;
  notificationExpiresAt: string | null;
  event: Booking['event'];
}
