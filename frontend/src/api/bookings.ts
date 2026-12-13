import { apiRequest } from './client';
import type { Booking } from './types';

export function createBooking(eventId: string, tickets: number) {
  return apiRequest<Booking>(`/api/events/${encodeURIComponent(eventId)}/book`, {
    method: 'POST',
    body: { tickets },
  });
}

export function getMyBookings() {
  return apiRequest<Booking[]>('/api/bookings/me');
}

/** Cancels `tickets` of the booking's confirmed tickets, or all of them (ADR-027). */
export function cancelBooking(id: string, tickets?: number) {
  return apiRequest<Booking>(
    `/api/bookings/${encodeURIComponent(id)}/cancel`,
    tickets === undefined ? { method: 'POST' } : { method: 'POST', body: { tickets } },
  );
}
