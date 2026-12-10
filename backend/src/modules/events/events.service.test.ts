import { describe, expect, it } from 'vitest';
import type { EventsRepository } from './events.repository.js';
import { createEventsService } from './events.service.js';

const NOW = new Date('2027-01-15T10:00:00.000Z');
const failure = new Error('connection reset');
const failing = {
  create: () => Promise.reject(failure),
  updateIfEditable: () => Promise.reject(failure),
} as unknown as EventsRepository;
const service = createEventsService({ events: failing, clock: { now: () => NOW } });

describe('events service with an unexpected database error', () => {
  it('passes it on unchanged when creating (the error handler answers a generic 500)', async () => {
    const input = {
      code: 'ROCK',
      name: 'Rock',
      venue: 'Hall',
      category: 'concert' as const,
      startsAt: new Date('2027-02-01T00:00:00Z'),
      ticketPrice: '1.00',
      seatsAvailable: 1,
    };

    await expect(service.create(input)).rejects.toBe(failure);
  });

  it('passes it on unchanged when updating', async () => {
    await expect(
      service.update('3f0b1d9e-8a43-4c7e-9a52-1d2f6b7c8e90', { name: 'X' }),
    ).rejects.toBe(failure);
  });
});
