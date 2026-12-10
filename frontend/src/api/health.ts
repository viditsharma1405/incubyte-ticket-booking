import { apiRequest } from './client';

export interface Health {
  status: 'ok';
}

export function getHealth(): Promise<Health> {
  return apiRequest<Health>('/api/health');
}
