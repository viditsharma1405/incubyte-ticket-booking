import { describe, expect, it } from 'vitest';
import { AppError } from '../../shared/errors/app-error.js';
import { assertCanAddSeats } from './inventory.rules.js';

const NOW = new Date('2027-01-15T10:00:00.000Z');
const future = new Date(NOW.getTime() + 1);
const base = {
  event: { startsAt: new Date('2027-02-01T00:00:00Z'), deletedAt: null, seatsAvailable: 40 },
  confirmedTickets: 60,
  seats: 10,
  now: NOW,
  maxSeatsPerEvent: 1000,
};

function errorCode(run: () => void): string | undefined {
  try {
    run();
    return undefined;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return (error as AppError).code;
  }
}

describe('assertCanAddSeats (BR-09, ADR-015)', () => {
  it('allows adding seats to an upcoming event within the capacity limit', () => {
    expect(() => assertCanAddSeats(base)).not.toThrow();
  });

  it('allows adding seats to a sold-out event', () => {
    expect(() =>
      assertCanAddSeats({ ...base, event: { ...base.event, seatsAvailable: 0 } }),
    ).not.toThrow();
  });

  it('rejects a missing event with 404', () => {
    expect(errorCode(() => assertCanAddSeats({ ...base, event: null }))).toBe('EVENT_NOT_FOUND');
  });

  it('rejects a deleted event with 404', () => {
    expect(
      errorCode(() => assertCanAddSeats({ ...base, event: { ...base.event, deletedAt: NOW } })),
    ).toBe('EVENT_NOT_FOUND');
  });

  it('rejects an event starting exactly now with 409 (AMB-14)', () => {
    expect(
      errorCode(() => assertCanAddSeats({ ...base, event: { ...base.event, startsAt: NOW } })),
    ).toBe('EVENT_STARTED');
  });

  it('allows an event starting 1 ms from now', () => {
    expect(() =>
      assertCanAddSeats({ ...base, event: { ...base.event, startsAt: future } }),
    ).not.toThrow();
  });

  it('allows reaching the capacity limit exactly (available + confirmed + new)', () => {
    // 40 available + 60 confirmed + 900 new = 1000
    expect(() => assertCanAddSeats({ ...base, seats: 900 })).not.toThrow();
  });

  it('rejects going one seat over the capacity limit with 409 SEAT_LIMIT_EXCEEDED', () => {
    expect(errorCode(() => assertCanAddSeats({ ...base, seats: 901 }))).toBe('SEAT_LIMIT_EXCEEDED');
  });

  it('counts confirmed tickets, so cancellations can never exceed the limit later', () => {
    // Only 40 seats are available, but capacity is already 1000.
    expect(errorCode(() => assertCanAddSeats({ ...base, confirmedTickets: 960, seats: 1 }))).toBe(
      'SEAT_LIMIT_EXCEEDED',
    );
  });

  it('explains the limit in the message', () => {
    expect(() => assertCanAddSeats({ ...base, seats: 901 })).toThrow(/1001.*1000/);
  });
});
