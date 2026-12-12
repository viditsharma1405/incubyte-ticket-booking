import { apiRequest } from './client';
import type { WaitlistEntry } from './types';

export function joinWaitlist(eventId: string) {
  return apiRequest<WaitlistEntry>(`/api/events/${encodeURIComponent(eventId)}/waitlist`, {
    method: 'POST',
  });
}

export function getMyWaitlist() {
  return apiRequest<WaitlistEntry[]>('/api/waitlist/me');
}

export function leaveWaitlist(id: string) {
  return apiRequest<undefined>(`/api/waitlist/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
