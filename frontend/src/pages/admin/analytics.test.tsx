import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as analytics from '../../api/analytics';
import type {
  AnalyticsFilters,
  AnalyticsOverview,
  AnalyticsTrends,
  EventPerformance,
  Granularity,
  WaitlistAnalytics,
} from '../../api/analytics';
import { ApiError } from '../../api/client';
import * as events from '../../api/events';
import * as venues from '../../api/venues';
import { formatMoney } from '../../lib/money';
import { signedIn } from '../../test/api-mocks';
import { deferred } from '../../test/deferred';
import { NOW, aSession, aUser, anAdmin } from '../../test/fixtures';
import { renderApp } from '../../test/render';

vi.mock('../../api/auth');
vi.mock('../../api/health');
vi.mock('../../api/events');
vi.mock('../../api/venues');
vi.mock('../../api/analytics');

/** NOW is 15 Jan 2027 in India, so the default range is 17 Dec 2026 - 15 Jan 2027. */
const DEFAULT = { from: '2026-12-17', to: '2027-01-15' };
const range = (f: { from: string; to: string } = DEFAULT) => ({ ...f, timeZone: 'Asia/Kolkata' });

const overview = (f = DEFAULT): AnalyticsOverview => ({
  range: range(f),
  bookingsMade: {
    basis: 'booked_at',
    bookings: 5,
    tickets: 12,
    grossValue: '460.00',
    cancelled: { bookings: 2, tickets: 5, value: '210.00' },
    stillConfirmed: { bookings: 3, tickets: 7, value: '250.00' },
    netValue: '250.00',
    cancellationRate: 40,
  },
  cancellationsMade: { basis: 'cancelled_at', cancellations: 2, tickets: 3, value: '110.00' },
});

const anEventRow = (overrides: Partial<EventPerformance>): EventPerformance => ({
  id: 'e-x',
  code: 'EVT-X',
  name: 'Event X',
  venue: 'City Arena',
  city: 'Mumbai',
  startsAt: '2027-03-01T14:00:00.000Z',
  removed: false,
  bookings: 0,
  tickets: 0,
  grossValue: '0.00',
  cancelledBookings: 0,
  cancelledValue: '0.00',
  confirmedTickets: 0,
  capacity: 100,
  occupancy: 0,
  ...overrides,
});
const ALPHA = anEventRow({
  id: 'e-alpha',
  name: 'Alpha Live',
  venue: 'Alpha Hall',
  startsAt: '2027-03-05T14:00:00.000Z',
  bookings: 2,
  tickets: 5,
  grossValue: '250.00',
  cancelledBookings: 1,
  cancelledValue: '150.00',
  confirmedTickets: 2,
  capacity: 7,
  occupancy: 28.6,
});
const BETA = anEventRow({
  id: 'e-beta',
  name: 'Beta Fest',
  venue: 'Beta Grounds',
  startsAt: '2027-03-20T14:00:00.000Z',
  removed: true,
  bookings: 3,
  tickets: 7,
  grossValue: '210.00',
  cancelledBookings: 1,
  cancelledValue: '60.00',
  confirmedTickets: 6,
  capacity: 6,
  occupancy: 100,
});
const GAMMA = anEventRow({
  id: 'e-gamma',
  name: 'Gamma Talk',
  venue: 'Gamma Room',
  startsAt: '2026-12-20T12:00:00.000Z',
  capacity: 0,
  occupancy: null,
});

const trends = (f = DEFAULT, granularity: Granularity = 'day'): AnalyticsTrends => ({
  range: range(f),
  granularity,
  buckets: [
    {
      start: f.from,
      end: f.from,
      bookingsMade: { bookings: 3, tickets: 6, value: '300.00' },
      cancellationsMade: { cancellations: 1, tickets: 2, value: '100.00' },
    },
    {
      start: f.to,
      end: f.to,
      bookingsMade: { bookings: 2, tickets: 6, value: '160.00' },
      cancellationsMade: { cancellations: 0, tickets: 0, value: '0.00' },
    },
  ],
});

const waitlist = (f = DEFAULT): WaitlistAnalytics => ({
  range: range(f),
  customers: {
    joined: 12,
    notificationsSent: 5,
    bookedAfterNotification: 2,
    windowsExpired: 3,
    currentlyWaiting: 4,
    conversionRate: 40,
  },
  admins: { joined: 1 },
});

function answer({ events = [GAMMA, ALPHA, BETA] }: { events?: EventPerformance[] } = {}) {
  vi.mocked(analytics.getAnalyticsOverview).mockImplementation((f) => Promise.resolve(overview(f)));
  vi.mocked(analytics.getEventPerformance).mockImplementation((f) =>
    Promise.resolve({
      range: range(f),
      events: f.eventId ? events.filter((e) => e.id === f.eventId) : events,
    }),
  );
  vi.mocked(analytics.getAnalyticsTrends).mockImplementation((f, g) =>
    Promise.resolve(trends(f, g)),
  );
  vi.mocked(analytics.getWaitlistAnalytics).mockImplementation((f) => Promise.resolve(waitlist(f)));
}

/** The filters every section was last asked for: they must always agree. */
function lastFilters(): AnalyticsFilters[] {
  return [
    vi.mocked(analytics.getAnalyticsOverview).mock.lastCall![0],
    vi.mocked(analytics.getEventPerformance).mock.lastCall![0],
    vi.mocked(analytics.getAnalyticsTrends).mock.lastCall![0],
    vi.mocked(analytics.getWaitlistAnalytics).mock.lastCall![0],
  ].map(({ from, to, eventId, venueId }) => ({ from, to, eventId, venueId }));
}
const allSections = (filters: AnalyticsFilters) => [filters, filters, filters, filters];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  signedIn(aSession(anAdmin()));
  vi.mocked(events.listEvents).mockResolvedValue([]);
  vi.mocked(venues.listVenues).mockResolvedValue([
    { id: 'v-alpha', name: 'Alpha Hall', city: 'Pune', occupied: false },
    { id: 'v-beta', name: 'Beta Grounds', city: 'Goa', occupied: false },
  ]);
  answer();
});

afterEach(() => {
  vi.useRealTimers();
});

const loaded = () => screen.findByRole('heading', { name: /event performance/i });
const card = (label: RegExp) => screen.getByRole('group', { name: label });

describe('Analytics page: access', () => {
  it('is in the navigation for admins and opens the dashboard', async () => {
    const { user } = renderApp('/admin');
    await user.click(await screen.findByRole('link', { name: 'Analytics' }));
    expect(await screen.findByRole('heading', { name: 'Analytics', level: 1 })).toBeInTheDocument();
  });

  it('is hidden from customers, and a customer opening it gets 403 without any analytics request', async () => {
    signedIn(aSession(aUser()));
    renderApp('/analytics');
    expect(await screen.findByRole('heading', { name: /not authorised/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Analytics' })).not.toBeInTheDocument();
    expect(analytics.getAnalyticsOverview).not.toHaveBeenCalled();
    expect(analytics.getWaitlistAnalytics).not.toHaveBeenCalled();
  });
});

describe('Analytics page: data', () => {
  it('asks every section for the last 30 India days and labels the range', async () => {
    renderApp('/analytics');
    await loaded();
    expect(lastFilters()).toEqual(
      allSections({ ...DEFAULT, eventId: undefined, venueId: undefined }),
    );
    expect(screen.getByText(/17 Dec 2026 – 15 Jan 2027/)).toBeInTheDocument();
    expect(screen.getByText(/india time/i)).toBeInTheDocument();
  });

  it('shows the overview cards in INR, as booking value and not revenue', async () => {
    renderApp('/analytics');
    await loaded();
    expect(within(card(/^bookings made/i)).getByText('5')).toBeInTheDocument();
    expect(within(card(/^tickets booked/i)).getByText('12')).toBeInTheDocument();
    expect(
      within(card(/gross booking value/i)).getByText(formatMoney('460.00')),
    ).toBeInTheDocument();
    expect(within(card(/net booking value/i)).getByText(formatMoney('250.00'))).toBeInTheDocument();
    expect(within(card(/cancellation rate/i)).getByText('40.0%')).toBeInTheDocument();
    expect(within(card(/currently confirmed/i)).getByText('7')).toBeInTheDocument();
    expect(within(card(/cancellations made/i)).getByText('2')).toBeInTheDocument();
    expect(
      within(card(/cancellations made/i)).getByText(/3 tickets · .*110\.00/),
    ).toBeInTheDocument();
    expect(screen.getByText(/not revenue/i)).toBeInTheDocument();
    expect(screen.queryByText(/\brevenue:/i)).not.toBeInTheDocument();
  });

  it('lists event performance with venue, status, capacity and occupancy', async () => {
    renderApp('/analytics');
    await loaded();
    const table = screen.getByRole('table', { name: /event performance/i });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('cell')[0]!.textContent)).toEqual([
      expect.stringContaining('Gamma Talk'),
      expect.stringContaining('Alpha Live'),
      expect.stringContaining('Beta Fest'),
    ]);
    const beta = rows[2]!;
    expect(within(beta).getByText('Removed')).toBeInTheDocument();
    expect(within(beta).getByText('Beta Grounds, Mumbai')).toBeInTheDocument();
    expect(within(beta).getByText(formatMoney('210.00'))).toBeInTheDocument();
    expect(within(beta).getByText('100.0%')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Past')).toBeInTheDocument(); // 20 Dec 2026 < NOW
    expect(within(rows[0]!).getByText('—')).toBeInTheDocument(); // capacity 0
    expect(within(rows[1]!).getByText('Upcoming')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('28.6%')).toBeInTheDocument();
  });

  it('sorts the event table by a column, then reverses it', async () => {
    const { user } = renderApp('/analytics');
    await loaded();
    const table = screen.getByRole('table', { name: /event performance/i });
    const names = () =>
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((r) => within(r).getAllByRole('cell')[0]!.textContent);
    await user.click(within(table).getByRole('button', { name: /bookings/i }));
    expect(names()).toEqual([
      expect.stringContaining('Beta'),
      expect.stringContaining('Alpha'),
      expect.stringContaining('Gamma'),
    ]);
    expect(within(table).getByRole('columnheader', { name: /bookings/i })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
    await user.click(within(table).getByRole('button', { name: /bookings/i }));
    expect(names()[0]).toContain('Gamma');
    expect(within(table).getByRole('columnheader', { name: /bookings/i })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
  });

  it('shows waitlist demand for customers and admin entries separately', async () => {
    renderApp('/analytics');
    await loaded();
    const section = screen.getByRole('region', { name: /waitlist demand/i });
    expect(within(section).getByRole('group', { name: /customers joined/i })).toHaveTextContent(
      '12',
    );
    expect(
      within(section).getByRole('group', { name: /availability emails sent/i }),
    ).toHaveTextContent('5');
    expect(
      within(section).getByRole('group', { name: /booked after the email/i }),
    ).toHaveTextContent('2');
    expect(within(section).getByRole('group', { name: /windows expired/i })).toHaveTextContent('3');
    expect(within(section).getByRole('group', { name: /waiting now/i })).toHaveTextContent('4');
    expect(within(section).getByRole('group', { name: /conversion/i })).toHaveTextContent('40.0%');
    expect(within(section).getByText(/1 admin entry .* not counted/i)).toBeInTheDocument();
  });

  it('shows "—" for conversion when no availability email was sent', async () => {
    vi.mocked(analytics.getWaitlistAnalytics).mockImplementation((f) =>
      Promise.resolve({
        ...waitlist(f),
        customers: {
          ...waitlist(f).customers,
          notificationsSent: 0,
          bookedAfterNotification: 0,
          conversionRate: null,
        },
      }),
    );
    renderApp('/analytics');
    await loaded();
    expect(screen.getByRole('group', { name: /conversion/i })).toHaveTextContent('—');
  });

  it('charts bookings and cancellations as separate series, with a table view of the same data', async () => {
    const { user } = renderApp('/analytics');
    await loaded();
    const section = screen.getByRole('region', { name: /bookings and cancellations over time/i });
    expect(
      within(section).getByRole('img', { name: /bookings made and cancellations made per day/i }),
    ).toBeInTheDocument();
    expect(within(section).getByText('Bookings made')).toBeInTheDocument();
    expect(within(section).getByText('Cancellations made')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: /show as table/i }));
    const rows = within(within(section).getByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('17 Dec 2026');
    expect(rows[0]).toHaveTextContent(formatMoney('300.00'));
    expect(rows[0]).toHaveTextContent(formatMoney('100.00'));
  });

  it('switches the trend between daily, weekly and monthly, refetching only the trend', async () => {
    const { user } = renderApp('/analytics');
    await loaded();
    const overviewCalls = vi.mocked(analytics.getAnalyticsOverview).mock.calls.length;
    for (const [label, granularity] of [
      ['Weekly', 'week'],
      ['Monthly', 'month'],
      ['Daily', 'day'],
    ] as const) {
      await user.click(screen.getByRole('radio', { name: label }));
      await waitFor(() =>
        expect(vi.mocked(analytics.getAnalyticsTrends).mock.lastCall?.[1]).toBe(granularity),
      );
      expect(
        await screen.findByRole('img', { name: new RegExp(`per ${granularity}`, 'i') }),
      ).toBeInTheDocument();
    }
    expect(analytics.getAnalyticsOverview).toHaveBeenCalledTimes(overviewCalls);
  });
});

describe('Analytics page: filters', () => {
  it('applies a new date range to every section', async () => {
    const { user } = renderApp('/analytics');
    await loaded();
    const from = screen.getByLabelText(/^from$/i);
    const to = screen.getByLabelText(/^to$/i);
    await user.clear(from);
    await user.type(from, '2026-12-01');
    await user.clear(to);
    await user.type(to, '2026-12-10');
    await user.click(screen.getByRole('button', { name: /apply/i }));
    await waitFor(() =>
      expect(lastFilters()).toEqual(
        allSections({
          from: '2026-12-01',
          to: '2026-12-10',
          eventId: undefined,
          venueId: undefined,
        }),
      ),
    );
    expect(await screen.findByText(/1 Dec 2026 – 10 Dec 2026/)).toBeInTheDocument();
  });

  it('refuses an end date before the start date without asking the server', async () => {
    const { user } = renderApp('/analytics');
    await loaded();
    const calls = vi.mocked(analytics.getAnalyticsOverview).mock.calls.length;
    const to = screen.getByLabelText(/^to$/i);
    await user.clear(to);
    await user.type(to, '2026-12-01');
    await user.click(screen.getByRole('button', { name: /apply/i }));
    expect(
      await screen.findByText('The end date must not be before the start date.'),
    ).toBeInTheDocument();
    expect(analytics.getAnalyticsOverview).toHaveBeenCalledTimes(calls);
  });

  it('filters every section by event, offering the events of the range', async () => {
    const { user } = renderApp('/analytics');
    await loaded();
    await user.selectOptions(screen.getByLabelText(/^event$/i), 'Beta Fest (removed)');
    await waitFor(() =>
      expect(lastFilters()).toEqual(
        allSections({ ...DEFAULT, eventId: 'e-beta', venueId: undefined }),
      ),
    );
    // The other events stay selectable.
    expect(
      within(screen.getByLabelText(/^event$/i)).getByRole('option', { name: 'Alpha Live' }),
    ).toBeInTheDocument();
  });

  it('filters every section by venue', async () => {
    const { user } = renderApp('/analytics');
    await loaded();
    await user.selectOptions(screen.getByLabelText(/^venue$/i), 'Beta Grounds, Goa');
    await waitFor(() =>
      expect(lastFilters()).toEqual(
        allSections({ ...DEFAULT, eventId: undefined, venueId: 'v-beta' }),
      ),
    );
  });

  it('reads the filters from the address, so a view can be shared', async () => {
    renderApp('/analytics?from=2026-12-01&to=2026-12-10&venueId=v-alpha&granularity=month');
    await loaded();
    expect(lastFilters()).toEqual(
      allSections({ from: '2026-12-01', to: '2026-12-10', eventId: undefined, venueId: 'v-alpha' }),
    );
    expect(vi.mocked(analytics.getAnalyticsTrends).mock.lastCall?.[1]).toBe('month');
    expect(screen.getByRole('radio', { name: 'Monthly' })).toBeChecked();
  });
});

describe('Analytics page: states', () => {
  it('shows a loading state until the data arrives', async () => {
    const pending = deferred<AnalyticsOverview>();
    vi.mocked(analytics.getAnalyticsOverview).mockReturnValue(pending.promise);
    renderApp('/analytics');
    expect(await screen.findByRole('status', { name: /loading analytics/i })).toBeInTheDocument();
    pending.resolve(overview());
    await loaded();
  });

  it('shows one empty state when nothing happened in the range', async () => {
    vi.mocked(analytics.getAnalyticsOverview).mockImplementation((f) =>
      Promise.resolve({
        ...overview(f),
        bookingsMade: {
          ...overview(f).bookingsMade,
          bookings: 0,
          tickets: 0,
          grossValue: '0.00',
          cancelled: { bookings: 0, tickets: 0, value: '0.00' },
          stillConfirmed: { bookings: 0, tickets: 0, value: '0.00' },
          netValue: '0.00',
          cancellationRate: null,
        },
        cancellationsMade: { basis: 'cancelled_at', cancellations: 0, tickets: 0, value: '0.00' },
      }),
    );
    vi.mocked(analytics.getEventPerformance).mockImplementation((f) =>
      Promise.resolve({ range: range(f), events: [] }),
    );
    vi.mocked(analytics.getWaitlistAnalytics).mockImplementation((f) =>
      Promise.resolve({
        range: range(f),
        customers: {
          joined: 0,
          notificationsSent: 0,
          bookedAfterNotification: 0,
          windowsExpired: 0,
          currentlyWaiting: 0,
          conversionRate: null,
        },
        admins: { joined: 0 },
      }),
    );
    renderApp('/analytics');
    expect(
      await screen.findByRole('heading', { name: /no activity in this range/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    // The filters stay, so another range can be chosen.
    expect(screen.getByLabelText(/^from$/i)).toBeInTheDocument();
  });

  it('shows an error with a retry that reloads the dashboard', async () => {
    vi.mocked(analytics.getAnalyticsOverview).mockRejectedValueOnce(
      new ApiError(503, 'SERVICE_UNAVAILABLE', 'The service is temporarily unavailable.'),
    );
    const { user } = renderApp('/analytics');
    expect(await screen.findByText('The service is temporarily unavailable.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    await loaded();
  });

  it('shows the server’s field message for a rejected range', async () => {
    vi.mocked(analytics.getAnalyticsOverview).mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'The request is invalid.', [
        { field: 'from', message: 'the range must be at most 366 days' },
      ]),
    );
    renderApp('/analytics?from=2020-01-01&to=2026-12-10');
    expect(await screen.findByText(/at most 366 days/)).toBeInTheDocument();
  });
});
