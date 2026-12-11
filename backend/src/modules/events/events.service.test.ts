import { describe, expect, it } from 'vitest';
import type { Database } from '../../shared/db/prisma.js';
import type { VenuesService } from '../venues/index.js';
import type { EventsRepository } from './events.repository.js';
import { createEventsService } from './events.service.js';

const NOW = new Date('2027-01-15T10:00:00.000Z');
const failure = new Error('connection reset');
const failing = {
  create: () => Promise.reject(failure),
  updateIfEditable: () => Promise.reject(failure),
} as unknown as EventsRepository;
/** Runs the transaction's work directly; the venue is always found. */
const db = { $transaction: (work: (tx: unknown) => unknown) => work({}) } as unknown as Database;
const venues = {
  resolveForEvent: () => Promise.resolve({ id: 'venue-1', name: 'Hall', city: 'Pune' }),
} as unknown as VenuesService;
const service = createEventsService({ db, events: failing, venues, clock: { now: () => NOW } });

describe('events service with an unexpected database error', () => {
  it('passes it on unchanged when creating (the error handler answers a generic 500)', async () => {
    const input = {
      code: 'ROCK',
      name: 'Rock',
      venue: { venueId: '3f0b1d9e-8a43-4c7e-9a52-1d2f6b7c8e91' },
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
