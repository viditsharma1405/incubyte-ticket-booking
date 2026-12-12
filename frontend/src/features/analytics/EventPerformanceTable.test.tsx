import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { EventPerformance } from '../../api/analytics';
import { EventPerformanceTable } from './EventPerformanceTable';

const row = (name: string, overrides: Partial<EventPerformance>): EventPerformance => ({
  id: name,
  code: name.toUpperCase(),
  name,
  venue: 'Hall',
  city: 'Pune',
  startsAt: '2027-03-01T14:00:00.000Z',
  removed: false,
  bookings: 1,
  tickets: 1,
  grossValue: '10.00',
  cancelledBookings: 0,
  cancelledValue: '0.00',
  confirmedTickets: 1,
  capacity: 10,
  occupancy: 10,
  ...overrides,
});
const EVENTS = [
  row('banjo', {
    startsAt: '2027-03-02T14:00:00.000Z',
    tickets: 9,
    grossValue: '900.00',
    confirmedTickets: 2,
    occupancy: null,
  }),
  row('accordion', {
    startsAt: '2027-03-03T14:00:00.000Z',
    tickets: 2,
    grossValue: '1000.00',
    confirmedTickets: 7,
    occupancy: 70,
  }),
  row('cello', {
    startsAt: '2027-03-01T14:00:00.000Z',
    tickets: 5,
    grossValue: '95.50',
    confirmedTickets: 5,
    occupancy: 50,
  }),
];

describe('EventPerformanceTable sorting', () => {
  it.each([
    ['Event', ['accordion', 'banjo', 'cello']], // names start ascending
    ['Date', ['cello', 'banjo', 'accordion']], // dates start ascending
    ['Tickets', ['banjo', 'cello', 'accordion']],
    ['Booking value', ['accordion', 'banjo', 'cello']], // by amount, not as text
    ['Confirmed', ['accordion', 'cello', 'banjo']],
    ['Occupancy', ['accordion', 'cello', 'banjo']], // no capacity sorts last
  ])('sorts by %s', async (column, expected) => {
    const user = userEvent.setup();
    render(<EventPerformanceTable events={EVENTS} now={new Date('2027-01-15T10:00:00Z')} />);
    await user.click(screen.getByRole('button', { name: column }));
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map((r) => within(r).getAllByRole('cell')[0]!.querySelector('p')!.textContent);
    expect(names).toEqual(expected);
  });
});
