import { apiRequest } from './client';
import type { Session, User } from './types';

export function register(input: { name: string; email: string; password: string }) {
  return apiRequest<{ user: User }>('/api/auth/register', { method: 'POST', body: input });
}

/** Sets the HttpOnly session cookie and the readable CSRF cookie; returns no token. */
export function login(input: { email: string; password: string }) {
  return apiRequest<Session>('/api/auth/login', { method: 'POST', body: input });
}

/** The current session, or a 401 ApiError when not logged in. */
export function getCurrentSession() {
  return apiRequest<Session>('/api/auth/me');
}

export function logout() {
  return apiRequest<void>('/api/auth/logout', { method: 'POST' });
}
