import { describe, expect, it } from 'vitest';
import { bookingAvailability, validateTicketQuantity } from './eventRules';

const NOW = new Date('2027-01-15T10:00:00.000Z');
const event = (overrides: { seatsAvailable?: number; startsAt?: string } = {}) => ({
  seatsAvailable: 10,
  startsAt: '2027-02-01T10:00:00.000Z',
  ...overrides,
});

/** Display rules only; the server enforces them again (architecture §8). */
describe('bookingAvailability (FR-FE-06)', () => {
  it('is open for an upcoming event with seats', () => {
    expect(bookingAvailability(event(), NOW)).toBe('open');
  });

  it('is sold out with no seats left', () => {
    expect(bookingAvailability(event({ seatsAvailable: 0 }), NOW)).toBe('sold-out');
  });

  it('is started when the event starts exactly now (AMB-08)', () => {
    expect(bookingAvailability(event({ startsAt: NOW.toISOString() }), NOW)).toBe('started');
  });

  it('reports started before sold out', () => {
    expect(
      bookingAvailability(event({ seatsAvailable: 0, startsAt: '2027-01-01T00:00:00Z' }), NOW),
    ).toBe('started');
  });
});

describe('validateTicketQuantity (FR-FE-05, EC-FE-03)', () => {
  it.each([
    ['1', null],
    ['10', null],
    ['', 'Enter the number of tickets.'],
    ['0', 'Book at least 1 ticket.'],
    ['-2', 'Book at least 1 ticket.'],
    ['1.5', 'Enter a whole number of tickets.'],
    ['abc', 'Enter a whole number of tickets.'],
    ['11', 'Only 10 seats are available.'],
  ])('"%s" -> %s', (value, expected) => {
    expect(validateTicketQuantity(value, 10)).toBe(expected);
  });

  it('uses the singular for one seat', () => {
    expect(validateTicketQuantity('2', 1)).toBe('Only 1 seat is available.');
  });
});
