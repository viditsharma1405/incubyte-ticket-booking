import type { TicketEvent } from '../../api/types';
import { deferred } from '../../test/deferred';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import * as events from '../../api/events';
import * as waitlist from '../../api/waitlist';
import { signedIn } from '../../test/api-mocks';
import { NOW, aSession, aWaitlistEntry, anAdmin, anEvent } from '../../test/fixtures';
import { FakeEventSource } from '../../test/fakeEventSource';
import { renderApp } from '../../test/render';

vi.mock('../../api/auth');
vi.mock('../../api/events');
vi.mock('../../api/bookings');
vi.mock('../../api/health');
vi.mock('../../api/waitlist');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  signedIn(aSession());
});

afterEach(() => {
  vi.useRealTimers();
});

const card = (name: string) => screen.getByRole('article', { name });

describe('event listing (FR-FE-03)', () => {
  it('shows a loading state, then every upcoming event with its key details', async () => {
    const items = [
      anEvent({
        name: 'Rock Night',
        venue: 'City Arena',
        category: 'concert',
        startsAt: '2027-03-01T14:00:00.000Z',
        ticketPrice: '49.90',
        seatsAvailable: 120,
      }),
      anEvent({ name: 'Tech Summit', venue: 'Expo Hall', category: 'conference' }),
    ];
    const pending = deferred<TicketEvent[]>();
    vi.mocked(events.listEvents).mockReturnValue(pending.promise);

    renderApp('/');

    expect(await screen.findByRole('status', { name: /loading events/i })).toBeInTheDocument();
    pending.resolve(items);
    const rock = await screen.findByRole('article', { name: 'Rock Night' });
    expect(rock).toHaveTextContent('City Arena, Mumbai');
    expect(rock).toHaveTextContent(/concert/i);
    expect(rock).toHaveTextContent('2027');
    expect(rock).toHaveTextContent('₹49.90');
    expect(rock).toHaveTextContent('120 seats left');
    expect(card('Tech Summit')).toHaveTextContent('Expo Hall');
    expect(screen.getByText('2 events')).toBeInTheDocument();
  });

  it('links each event to its details page', async () => {
    const event = anEvent({ name: 'Rock Night' });
    vi.mocked(events.listEvents).mockResolvedValue([event]);

    renderApp('/');

    const link = within(await screen.findByRole('article', { name: 'Rock Night' })).getByRole(
      'link',
      { name: /details/i },
    );
    expect(link).toHaveAttribute('href', `/events/${event.id}`);
  });

  it('shows an empty state when there are no upcoming events (EC-FE-10)', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([]);

    renderApp('/');

    expect(await screen.findByRole('heading', { name: /the stage is empty/i })).toBeInTheDocument();
  });

  it('shows the error and lets the user retry (EC-FE-09)', async () => {
    vi.mocked(events.listEvents)
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server.'))
      .mockResolvedValueOnce([anEvent({ name: 'Rock Night' })]);
    const { user } = renderApp('/');

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server.');
    await user.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByRole('article', { name: 'Rock Night' })).toBeInTheDocument();
  });
});

describe('booking availability on the cards (FR-FE-06, EC-FE-01/02)', () => {
  it('offers Book for an open event', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([anEvent({ name: 'Open', seatsAvailable: 3 })]);

    renderApp('/');

    const open = await screen.findByRole('article', { name: 'Open' });
    expect(within(open).getByRole('button', { name: /^book/i })).toBeEnabled();
    expect(open).toHaveTextContent('Only 3 seats left');
  });

  it('says Sold out and offers the waitlist instead of Book when no seats are left (FR-FE-20)', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([
      anEvent({ id: 'e-full', name: 'Full', seatsAvailable: 0 }),
    ]);

    renderApp('/');

    const full = await screen.findByRole('article', { name: 'Full' });
    expect(full).toHaveTextContent('Sold out');
    expect(within(full).queryByRole('button', { name: /book/i })).not.toBeInTheDocument();
    expect(within(full).getByRole('button', { name: 'Join the waitlist for Full' })).toBeEnabled();
  });

  it('joins the waitlist right from the card and says so', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([
      anEvent({ id: 'e-full', name: 'Full', seatsAvailable: 0 }),
    ]);
    vi.mocked(waitlist.joinWaitlist).mockResolvedValue(aWaitlistEntry({ position: 1 }));
    const { user } = renderApp('/');

    const full = await screen.findByRole('article', { name: 'Full' });
    await user.click(within(full).getByRole('button', { name: 'Join the waitlist for Full' }));

    expect(waitlist.joinWaitlist).toHaveBeenCalledWith('e-full');
    const status = await within(full).findByRole('status', { name: 'Waitlist' });
    expect(status).toHaveTextContent('On the waitlist — #1 in line');
    expect(status).toHaveTextContent('Not held');
    expect(within(status).getByRole('link', { name: 'My Waitlist' })).toHaveAttribute(
      'href',
      '/waitlist',
    );
    expect(
      within(full).queryByRole('button', { name: /join the waitlist/i }),
    ).not.toBeInTheDocument();
  });

  it('tells an admin they joined but will not be notified (AMB-36)', async () => {
    signedIn(aSession(anAdmin()));
    vi.mocked(events.listEvents).mockResolvedValue([
      anEvent({ id: 'e-full', name: 'Full', seatsAvailable: 0 }),
      anEvent({ id: 'e-open', name: 'Open', seatsAvailable: 5 }),
    ]);
    vi.mocked(waitlist.joinWaitlist).mockResolvedValue(
      aWaitlistEntry({ position: null, notificationEligible: false }),
    );
    const { user } = renderApp('/');

    const full = await screen.findByRole('article', { name: 'Full' });
    const open = screen.getByRole('article', { name: 'Open' });
    expect(within(open).queryByRole('button', { name: /waitlist/i })).not.toBeInTheDocument();
    await user.click(within(full).getByRole('button', { name: 'Join the waitlist for Full' }));
    expect(await within(full).findByRole('status', { name: 'Waitlist' })).toHaveTextContent(
      "On the waitlist — admins aren't notified",
    );
  });

  it('says so when the account is already on the waitlist', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([
      anEvent({ id: 'e-full', name: 'Full', seatsAvailable: 0 }),
    ]);
    vi.mocked(waitlist.joinWaitlist).mockRejectedValue(
      new ApiError(409, 'ALREADY_ON_WAITLIST', 'You are already on the waitlist for this event.'),
    );
    const { user } = renderApp('/');

    const full = await screen.findByRole('article', { name: 'Full' });
    await user.click(within(full).getByRole('button', { name: 'Join the waitlist for Full' }));
    expect(await within(full).findByRole('status', { name: 'Waitlist' })).toHaveTextContent(
      'Already on the waitlist',
    );
  });

  it('reloads the list when seats came back before the join', async () => {
    vi.mocked(events.listEvents)
      .mockResolvedValueOnce([anEvent({ id: 'e-full', name: 'Full', seatsAvailable: 0 })])
      .mockResolvedValue([anEvent({ id: 'e-full', name: 'Full', seatsAvailable: 2 })]);
    vi.mocked(waitlist.joinWaitlist).mockRejectedValue(
      new ApiError(409, 'SEATS_AVAILABLE', 'Seats are available: book instead.'),
    );
    const { user } = renderApp('/');

    const full = await screen.findByRole('article', { name: 'Full' });
    await user.click(within(full).getByRole('button', { name: 'Join the waitlist for Full' }));
    expect(await screen.findByRole('button', { name: 'Book Full' })).toBeEnabled();
    expect(events.listEvents).toHaveBeenCalledTimes(2);
  });

  it('shows why a join failed and lets the user try again', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([
      anEvent({ id: 'e-full', name: 'Full', seatsAvailable: 0 }),
    ]);
    vi.mocked(waitlist.joinWaitlist).mockRejectedValueOnce(
      new ApiError(503, 'SERVICE_UNAVAILABLE', 'The service is temporarily unavailable.'),
    );
    const { user } = renderApp('/');

    const full = await screen.findByRole('article', { name: 'Full' });
    await user.click(within(full).getByRole('button', { name: 'Join the waitlist for Full' }));
    expect(await within(full).findByRole('alert')).toHaveTextContent(
      'The service is temporarily unavailable.',
    );
    expect(within(full).getByRole('button', { name: 'Join the waitlist for Full' })).toBeEnabled();
  });

  it('disables Book once the event has started while the page was open', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([
      anEvent({ name: 'Starting', startsAt: NOW.toISOString() }),
    ]);

    renderApp('/');

    const started = await screen.findByRole('article', { name: 'Starting' });
    expect(within(started).getByRole('button', { name: /booking closed/i })).toBeDisabled();
  });
});

describe('search and filters (FR-FE-04)', () => {
  it('searches by name and keeps the filters in the URL', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([
      anEvent({ name: 'Rock Night' }),
      anEvent({ name: 'Jazz' }),
    ]);
    vi.mocked(events.searchEvents).mockResolvedValue([anEvent({ name: 'Rock Night' })]);
    const { user, router } = renderApp('/');

    await user.type(await screen.findByLabelText(/search events/i), 'rock');
    await user.click(screen.getByRole('button', { name: /^search$/i }));

    expect(events.searchEvents).toHaveBeenLastCalledWith({ name: 'rock' });
    expect(await screen.findByText('1 event')).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Jazz' })).not.toBeInTheDocument();
    expect(router.state.location.search).toBe('?name=rock');
  });

  it('sends venue, category, date range and price range to the search endpoint', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([]);
    vi.mocked(events.searchEvents).mockResolvedValue([]);
    const { user } = renderApp('/');

    await user.click(await screen.findByRole('button', { name: /more filters/i }));
    await user.type(screen.getByLabelText(/venue/i), 'arena');
    await user.selectOptions(screen.getByLabelText(/category/i), 'sports');
    await user.type(screen.getByLabelText(/^from/i), '2027-03-01');
    await user.type(screen.getByLabelText(/^to/i), '2027-03-31');
    await user.type(screen.getByLabelText(/min price/i), '10');
    await user.type(screen.getByLabelText(/max price/i), '99.5');
    await user.click(screen.getByRole('button', { name: /^search$/i }));

    expect(events.searchEvents).toHaveBeenLastCalledWith({
      venue: 'arena',
      category: 'sports',
      from: new Date(2027, 2, 1).toISOString(),
      to: new Date(2027, 2, 31, 23, 59, 59, 999).toISOString(),
      minPrice: '10',
      maxPrice: '99.5',
    });
    expect(
      await screen.findByRole('heading', { name: /nothing matches that/i }),
    ).toBeInTheDocument();
  });

  it('filters by event type with one click, keeping other filters (chips)', async () => {
    vi.mocked(events.searchEvents).mockResolvedValue([
      anEvent({ name: 'Derby', category: 'sports' }),
    ]);
    const { user, router } = renderApp('/?name=der');

    const types = await screen.findByRole('group', { name: /event type/i });
    expect(within(types).getByRole('button', { name: 'All' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(types).getByRole('button', { name: 'Sports' }));

    expect(events.searchEvents).toHaveBeenLastCalledWith({ name: 'der', category: 'sports' });
    expect(router.state.location.search).toBe('?name=der&category=sports');
    expect(
      within(await screen.findByRole('group', { name: /event type/i })).getByRole('button', {
        name: 'Sports',
      }),
    ).toHaveAttribute('aria-pressed', 'true');

    await user.click(
      within(screen.getByRole('group', { name: /event type/i })).getByRole('button', {
        name: 'All',
      }),
    );
    expect(router.state.location.search).toBe('?name=der');
  });

  it('runs the search from a shared URL on load', async () => {
    vi.mocked(events.searchEvents).mockResolvedValue([
      anEvent({ name: 'Derby', category: 'sports' }),
    ]);

    renderApp('/?category=sports');

    expect(await screen.findByRole('article', { name: 'Derby' })).toBeInTheDocument();
    expect(events.searchEvents).toHaveBeenCalledWith({ category: 'sports' });
    expect(events.listEvents).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/category/i)).toHaveValue('sports');
  });

  it('clears all filters and shows every upcoming event again', async () => {
    vi.mocked(events.searchEvents).mockResolvedValue([]);
    vi.mocked(events.listEvents).mockResolvedValue([anEvent({ name: 'Rock Night' })]);
    const { user, router } = renderApp('/?name=zzz');

    await user.click(await screen.findByRole('button', { name: /clear filters/i }));

    expect(await screen.findByRole('article', { name: 'Rock Night' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
    expect(screen.getByLabelText(/search events/i)).toHaveValue('');
  });

  it('shows the server explanation for an invalid filter combination', async () => {
    vi.mocked(events.searchEvents).mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'The request is invalid.', [
        { field: 'maxPrice', message: 'must not be below minPrice' },
      ]),
    );

    renderApp('/?minPrice=50&maxPrice=10');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Max price must not be below minPrice',
    );
    await waitFor(() =>
      expect(screen.queryByRole('status', { name: /loading/i })).not.toBeInTheDocument(),
    );
  });
});

describe('live seat counts (FR-LIVE-02, ADR-022)', () => {
  beforeEach(() => {
    FakeEventSource.reset();
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.mocked(events.listEvents).mockResolvedValue([
      anEvent({ id: 'e-rock', name: 'Rock Night', seatsAvailable: 120 }),
    ]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function liveList() {
    renderApp('/');
    await screen.findByRole('article', { name: 'Rock Night' });
    const source = FakeEventSource.latest();
    source.open();
    source.emit('snapshot', [{ id: 'e-rock', seatsAvailable: 120 }]);
    return source;
  }

  it('updates a card the moment someone books, with no "Live" badge on the page', async () => {
    const source = await liveList();

    expect(source.url).toBe('/api/live/seats');
    expect(screen.queryByText('Live')).not.toBeInTheDocument();
    source.emit('seats', { id: 'e-rock', seatsAvailable: 118, removed: false });

    expect(card('Rock Night')).toHaveTextContent('118 seats left');
    expect(card('Rock Night')).toHaveTextContent('2 just booked');
  });

  it('shows seats coming back (a cancellation or added seats)', async () => {
    const source = await liveList();

    source.emit('seats', { id: 'e-rock', seatsAvailable: 123, removed: false });

    expect(card('Rock Night')).toHaveTextContent('123 seats left');
    expect(card('Rock Night')).toHaveTextContent('3 just opened up');
  });

  it('turns a card sold out when the last seat goes', async () => {
    const source = await liveList();

    source.emit('seats', { id: 'e-rock', seatsAvailable: 0, removed: false });

    const rock = card('Rock Night');
    expect(rock).toHaveTextContent('Sold out');
    expect(within(rock).queryByRole('button', { name: /book/i })).not.toBeInTheDocument();
    expect(
      within(rock).getByRole('button', { name: 'Join the waitlist for Rock Night' }),
    ).toBeInTheDocument();
  });

  it('shows a low seat count as plain text, without a blinking dot', async () => {
    const source = await liveList();

    source.emit('seats', { id: 'e-rock', seatsAvailable: 1, removed: false });

    const rock = card('Rock Night');
    expect(rock).toHaveTextContent('1 seat left');
    expect(rock.querySelector('.animate-pulse-dot')).toBeNull();
  });

  it('drops the card when the event is removed', async () => {
    const source = await liveList();

    source.emit('seats', { id: 'e-rock', seatsAvailable: 120, removed: true });

    expect(screen.queryByRole('article', { name: 'Rock Night' })).not.toBeInTheDocument();
  });

  it('falls back to the loaded counts while reconnecting, without a status label', async () => {
    const source = await liveList();
    source.emit('seats', { id: 'e-rock', seatsAvailable: 100, removed: false });

    source.fail('retrying');

    expect(screen.queryByText('Reconnecting…')).not.toBeInTheDocument();
    expect(card('Rock Night')).toHaveTextContent('120 seats left');
  });
});
