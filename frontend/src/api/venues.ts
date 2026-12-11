import { apiRequest } from './client';
import type { VenueOption } from './types';

export interface VenueQuery {
  /** Marks venues booked on this date (in India); ISO 8601. */
  startsAt?: string;
  /** The event being edited, which never blocks its own venue. */
  excludeEventId?: string;
}

/** Admin only: active venues for the event form (ADR-019). */
export function listVenues(query: VenueQuery = {}) {
  const params = new URLSearchParams();
  if (query.startsAt) params.set('startsAt', query.startsAt);
  if (query.excludeEventId) params.set('excludeEventId', query.excludeEventId);
  const search = params.toString();
  return apiRequest<VenueOption[]>(`/api/venues${search ? `?${search}` : ''}`);
}
