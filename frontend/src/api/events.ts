import { apiRequest } from './client';
import type { EventChanges, EventFilters, EventInput, TicketEvent } from './types';

const FILTER_KEYS = ['name', 'venue', 'category', 'from', 'to', 'minPrice', 'maxPrice'] as const;
const eventPath = (id: string) => `/api/events/${encodeURIComponent(id)}`;

export function listEvents() {
  return apiRequest<TicketEvent[]>('/api/events');
}

/** Only non-blank filters are sent; the server validates them and applies AND. */
export function searchEvents(filters: EventFilters) {
  const params = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = filters[key]?.trim();
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return apiRequest<TicketEvent[]>(`/api/events/search${query ? `?${query}` : ''}`);
}

export function getEvent(id: string) {
  return apiRequest<TicketEvent>(eventPath(id));
}

export function createEvent(input: EventInput) {
  return apiRequest<TicketEvent>('/api/events', { method: 'POST', body: input });
}

export function updateEvent(id: string, changes: EventChanges) {
  return apiRequest<TicketEvent>(eventPath(id), { method: 'PUT', body: changes });
}

export function deleteEvent(id: string) {
  return apiRequest<void>(eventPath(id), { method: 'DELETE' });
}

export function addSeats(id: string, seats: number) {
  return apiRequest<TicketEvent>(`${eventPath(id)}/add-seats`, { method: 'POST', body: { seats } });
}
