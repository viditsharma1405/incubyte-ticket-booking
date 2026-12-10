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

export function cancelBooking(id: string) {
  return apiRequest<Booking>(`/api/bookings/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
}
