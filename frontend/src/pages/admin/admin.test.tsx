import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import * as events from '../../api/events';
import type { VenueOption } from '../../api/types';
import * as venues from '../../api/venues';
import { signedIn } from '../../test/api-mocks';
import { NOW, aSession, anAdmin, anEvent } from '../../test/fixtures';
import { FakeEventSource } from '../../test/fakeEventSource';
import { renderApp } from '../../test/render';

vi.mock('../../api/auth');
vi.mock('../../api/events');
vi.mock('../../api/bookings');
vi.mock('../../api/health');
vi.mock('../../api/venues');

/** The picker's options; `occupied` lists the ids booked on any date that is asked about. */
const VENUES: Omit<VenueOption, 'occupied'>[] = [
  { id: 'v-wankhede', name: 'Wankhede Stadium', city: 'Mumbai' },
  { id: 'v-eden', name: 'Eden Gardens', city: 'Kolkata' },
  { id: 'v-jln-delhi', name: 'Jawaharlal Nehru Stadium', city: 'New Delhi' },
  { id: 'v-jln-kochi', name: 'Jawaharlal Nehru Stadium', city: 'Kochi' },
];
function venuesBookedOnAnyDate(occupied: string[] = []) {
  vi.mocked(venues.listVenues).mockImplementation((query = {}) =>
    Promise.resolve(
      VENUES.map((v) => ({
        ...v,
        occupied: query.startsAt !== undefined && occupied.includes(v.id),
      })),
    ),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  signedIn(aSession(anAdmin()));
  venuesBookedOnAnyDate();
});

const venueBox = () => screen.getByRole('combobox', { name: /^venue$/i });
const optionNames = () =>
  within(screen.getByRole('listbox', { name: 'Venues' }))
    .getAllByRole('option')
    .map((option) => option.textContent);

afterEach(() => {
  vi.useRealTimers();
});

const rock = () =>
  anEvent({
    id: 'e-rock',
    code: 'ROCK-2027',
    name: 'Rock Night',
    venue: 'City Arena',
    category: 'concert',
    startsAt: new Date(2027, 2, 1, 19, 30).toISOString(),
    ticketPrice: '49.90',
    seatsAvailable: 120,
  });
const row = (name: string) => screen.getByRole('row', { name: new RegExp(name) });

describe('admin dashboard (FR-FE-09..12)', () => {
  it('lists the upcoming events with their management actions', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([rock()]);

    renderApp('/admin');

    const line = await screen.findByRole('row', { name: /Rock Night/ });
    expect(line).toHaveTextContent('ROCK-2027');
    expect(line).toHaveTextContent('City Arena, Mumbai');
    expect(line).toHaveTextContent('₹49.90');
    expect(line).toHaveTextContent('120');
    expect(within(line).getByRole('link', { name: /edit/i })).toHaveAttribute(
      'href',
      '/admin/events/e-rock/edit',
    );
    expect(within(line).getByRole('button', { name: /add seats/i })).toBeInTheDocument();
    expect(within(line).getByRole('button', { name: /delete/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /new event/i })).toHaveAttribute(
      'href',
      '/admin/events/new',
    );
  });

  it('shows an empty state', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([]);

    renderApp('/admin');

    expect(await screen.findByRole('heading', { name: /no upcoming events/i })).toBeInTheDocument();
  });
});

describe('create event (FR-FE-09)', () => {
  it('does not ask for a code: the server assigns one (ADR-020)', async () => {
    renderApp('/admin/events/new');

    expect(await screen.findByLabelText(/^name/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^code/i)).not.toBeInTheDocument();
    expect(
      screen.getByText('The event code (e.g. EVT-000123) is assigned when you create the event.'),
    ).toBeInTheDocument();
  });

  it('validates the fields before calling the API', async () => {
    const { user } = renderApp('/admin/events/new');

    await user.click(await screen.findByRole('button', { name: /create event/i }));

    for (const message of [
      'Enter a name.',
      'Choose a venue.',
      'Choose a date and time.',
      'Enter a price, e.g. 49.90.',
      'Enter a whole number of seats.',
    ]) {
      expect(screen.getByText(message)).toBeInTheDocument();
    }
    expect(events.createEvent).not.toHaveBeenCalled();
  });

  it('rejects a start time in the past', async () => {
    const { user } = renderApp('/admin/events/new');

    await user.type(await screen.findByLabelText(/date and time/i), '2026-12-01T10:00');
    await user.click(screen.getByRole('button', { name: /create event/i }));

    expect(screen.getByText('The event must start in the future.')).toBeInTheDocument();
  });

  it('creates the event at the chosen venue and returns to the dashboard', async () => {
    vi.mocked(events.createEvent).mockResolvedValue(rock());
    vi.mocked(events.listEvents).mockResolvedValue([rock()]);
    const { user } = renderApp('/admin/events/new');

    await user.type(await screen.findByLabelText(/^name/i), 'Rock Night');
    await user.selectOptions(screen.getByLabelText(/category/i), 'concert');
    await user.type(screen.getByLabelText(/date and time/i), '2027-03-01T19:30');
    await user.click(venueBox());
    await user.click(await screen.findByRole('option', { name: /Wankhede Stadium, Mumbai/ }));
    await user.type(screen.getByLabelText(/ticket price/i), '49.9');
    await user.type(screen.getByLabelText(/^seats/i), '120');
    await user.click(screen.getByRole('button', { name: /create event/i }));

    expect(events.createEvent).toHaveBeenCalledWith({
      name: 'Rock Night',
      venueId: 'v-wankhede',
      category: 'concert',
      startsAt: new Date(2027, 2, 1, 19, 30).toISOString(),
      ticketPrice: '49.9',
      seatsAvailable: 120,
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: /manage events/i }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Rock Night was created with code ROCK-2027.'),
    ).toBeInTheDocument();
  });

  it('shows a code clash as a form message (the code is not a form field)', async () => {
    vi.mocked(events.createEvent).mockRejectedValue(
      new ApiError(
        409,
        'EVENT_CODE_TAKEN',
        'Event code ROCK-2027 is already used by an existing or removed event.',
      ),
    );
    const { user } = renderApp('/admin/events/new');

    await user.type(await screen.findByLabelText(/^name/i), 'Rock');
    await user.click(venueBox());
    await user.click(await screen.findByRole('option', { name: /Eden Gardens/ }));
    await user.selectOptions(screen.getByLabelText(/category/i), 'concert');
    await user.type(screen.getByLabelText(/date and time/i), '2027-03-01T19:30');
    await user.type(screen.getByLabelText(/ticket price/i), '10');
    await user.type(screen.getByLabelText(/^seats/i), '5');
    await user.click(screen.getByRole('button', { name: /create event/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Event code ROCK-2027 is already used by an existing or removed event.',
    );
  });
});

describe('venue picker (ADR-019)', () => {
  it('lists every venue with its city, then "Other", and filters as you type', async () => {
    const { user } = renderApp('/admin/events/new');

    await user.click(await screen.findByRole('combobox', { name: /^venue$/i }));

    expect(venues.listVenues).toHaveBeenCalledWith({});
    expect(optionNames()).toEqual([
      'Wankhede Stadium, Mumbai',
      'Eden Gardens, Kolkata',
      'Jawaharlal Nehru Stadium, New Delhi',
      'Jawaharlal Nehru Stadium, Kochi',
      'Other – Add a new venue',
    ]);
    await user.type(venueBox(), 'nehru');
    expect(optionNames()).toEqual([
      'Jawaharlal Nehru Stadium, New Delhi',
      'Jawaharlal Nehru Stadium, Kochi',
      'Other – Add a new venue',
    ]);
    await user.click(screen.getByRole('option', { name: /Kochi/ }));
    expect(venueBox()).toHaveValue('Jawaharlal Nehru Stadium, Kochi');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('greys out venues booked on the chosen date and does not let you pick them', async () => {
    venuesBookedOnAnyDate(['v-wankhede']);
    const { user } = renderApp('/admin/events/new');

    await user.type(await screen.findByLabelText(/date and time/i), '2027-03-01T19:30');
    await waitFor(() =>
      expect(venues.listVenues).toHaveBeenLastCalledWith({
        startsAt: new Date(2027, 2, 1, 19, 30).toISOString(),
      }),
    );
    await user.click(venueBox());
    const booked = await screen.findByRole('option', { name: /Wankhede Stadium, Mumbai/ });

    expect(booked).toHaveAttribute('aria-disabled', 'true');
    expect(booked).toHaveTextContent(/booked on this date/i);
    await user.click(booked);
    expect(venueBox()).toHaveValue('');
    expect(screen.getByRole('option', { name: /Eden Gardens/ })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('skips booked venues with the arrow keys and picks with Enter', async () => {
    venuesBookedOnAnyDate(['v-wankhede']);
    const { user } = renderApp('/admin/events/new');

    await user.type(await screen.findByLabelText(/date and time/i), '2027-03-01T19:30');
    await waitFor(() => expect(venues.listVenues).toHaveBeenCalledTimes(2));
    await user.click(venueBox());
    await user.keyboard('{ArrowDown}{Enter}');

    expect(venueBox()).toHaveValue('Eden Gardens, Kolkata');
  });

  it('goes back with ArrowUp, and Escape closes the list keeping the choice', async () => {
    const { user } = renderApp('/admin/events/new');

    await user.click(await screen.findByRole('combobox', { name: /^venue$/i }));
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{Enter}');
    expect(venueBox()).toHaveValue('Wankhede Stadium, Mumbai');

    await user.click(screen.getByLabelText(/^name/i));
    await user.click(venueBox());
    expect(screen.getByRole('listbox', { name: 'Venues' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(venueBox()).toHaveValue('Wankhede Stadium, Mumbai');
  });

  it('shows server validation of a new venue at its fields', async () => {
    vi.mocked(events.createEvent).mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'The request is invalid.', [
        { field: 'newVenue.city', message: 'must be at most 80 characters' },
      ]),
    );
    const { user } = renderApp('/admin/events/new');

    await user.type(await screen.findByLabelText(/^name/i), 'Rock');
    await user.selectOptions(screen.getByLabelText(/category/i), 'concert');
    await user.type(screen.getByLabelText(/date and time/i), '2027-03-01T19:30');
    await user.click(venueBox());
    await user.click(screen.getByRole('option', { name: 'Other – Add a new venue' }));
    await user.type(screen.getByLabelText(/^venue name/i), 'Sunset Lawn');
    await user.type(screen.getByLabelText(/^city/i), 'Goa');
    await user.type(screen.getByLabelText(/ticket price/i), '10');
    await user.type(screen.getByLabelText(/^seats/i), '5');
    await user.click(screen.getByRole('button', { name: /create event/i }));

    expect(await screen.findByText('City must be at most 80 characters')).toBeInTheDocument();
    expect(screen.getByLabelText(/^city/i)).toHaveAttribute('aria-invalid', 'true');
  });

  it('warns and blocks saving when the chosen venue is booked on the new date', async () => {
    venuesBookedOnAnyDate(['v-wankhede']);
    const { user } = renderApp('/admin/events/new');

    await user.click(await screen.findByRole('combobox', { name: /^venue$/i }));
    await user.click(screen.getByRole('option', { name: /Wankhede Stadium, Mumbai/ }));
    await user.type(screen.getByLabelText(/date and time/i), '2027-03-01T19:30');

    expect(
      await screen.findByText(
        'Wankhede Stadium, Mumbai is already booked on this date. Choose another venue or date.',
      ),
    ).toBeInTheDocument();
    expect(venueBox()).toHaveAttribute('aria-invalid', 'true');
    await user.click(screen.getByRole('button', { name: /create event/i }));
    expect(events.createEvent).not.toHaveBeenCalled();
  });

  it('adds a new venue with "Other": name and city are required', async () => {
    vi.mocked(events.createEvent).mockResolvedValue(rock());
    vi.mocked(events.listEvents).mockResolvedValue([rock()]);
    const { user } = renderApp('/admin/events/new');

    await user.type(await screen.findByLabelText(/^name/i), 'Rock Night');
    await user.selectOptions(screen.getByLabelText(/category/i), 'concert');
    await user.type(screen.getByLabelText(/date and time/i), '2027-03-01T19:30');
    await user.type(screen.getByLabelText(/ticket price/i), '49.9');
    await user.type(screen.getByLabelText(/^seats/i), '120');
    await user.click(venueBox());
    await user.click(screen.getByRole('option', { name: 'Other – Add a new venue' }));
    await user.click(screen.getByRole('button', { name: /create event/i }));

    expect(screen.getByText('Enter the venue name.')).toBeInTheDocument();
    expect(screen.getByText('Enter the city.')).toBeInTheDocument();
    expect(events.createEvent).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/^venue name/i), 'Sunset Lawn');
    await user.type(screen.getByLabelText(/^city/i), 'Goa');
    await user.click(screen.getByRole('button', { name: /create event/i }));

    expect(events.createEvent).toHaveBeenCalledWith({
      name: 'Rock Night',
      newVenue: { name: 'Sunset Lawn', city: 'Goa' },
      category: 'concert',
      startsAt: new Date(2027, 2, 1, 19, 30).toISOString(),
      ticketPrice: '49.9',
      seatsAvailable: 120,
    });
  });

  it("shows the server's venue conflict at the venue and refreshes the venues", async () => {
    vi.mocked(events.createEvent).mockRejectedValue(
      new ApiError(
        409,
        'VENUE_UNAVAILABLE',
        'Eden Gardens, Kolkata already has an event on 2027-03-01.',
      ),
    );
    const { user } = renderApp('/admin/events/new');

    await user.type(await screen.findByLabelText(/^name/i), 'Rock');
    await user.selectOptions(screen.getByLabelText(/category/i), 'concert');
    await user.type(screen.getByLabelText(/date and time/i), '2027-03-01T19:30');
    await user.click(venueBox());
    await user.click(screen.getByRole('option', { name: /Eden Gardens/ }));
    await user.type(screen.getByLabelText(/ticket price/i), '10');
    await user.type(screen.getByLabelText(/^seats/i), '5');
    const callsBefore = vi.mocked(venues.listVenues).mock.calls.length;
    await user.click(screen.getByRole('button', { name: /create event/i }));

    expect(
      await screen.findByText('Eden Gardens, Kolkata already has an event on 2027-03-01.'),
    ).toBeInTheDocument();
    expect(venueBox()).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() =>
      expect(vi.mocked(venues.listVenues).mock.calls.length).toBeGreaterThan(callsBefore),
    );
  });
});

describe('edit event (FR-FE-10)', () => {
  it('loads the event, sends only the changed fields and returns to the dashboard', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(rock());
    vi.mocked(events.updateEvent).mockResolvedValue({ ...rock(), ticketPrice: '55.00' });
    vi.mocked(events.listEvents).mockResolvedValue([rock()]);
    const { user } = renderApp('/admin/events/e-rock/edit');

    const price = await screen.findByLabelText(/ticket price/i);
    expect(screen.getByLabelText(/^name/i)).toHaveValue('Rock Night');
    expect(venueBox()).toHaveValue('City Arena, Mumbai');
    await waitFor(() =>
      expect(venues.listVenues).toHaveBeenCalledWith({
        startsAt: rock().startsAt,
        excludeEventId: 'e-rock',
      }),
    );
    expect(screen.getByLabelText(/date and time/i)).toHaveValue('2027-03-01T19:30');
    expect(screen.queryByLabelText(/^seats/i)).not.toBeInTheDocument();
    // The code is shown but cannot be changed (ADR-020); it is never sent.
    expect(screen.getByLabelText(/^code/i)).toHaveValue('ROCK-2027');
    expect(screen.getByLabelText(/^code/i)).toHaveAttribute('readonly');
    await user.clear(price);
    await user.type(price, '55');
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    expect(events.updateEvent).toHaveBeenCalledWith('e-rock', { ticketPrice: '55' });
    expect(await screen.findByText('Rock Night was updated.')).toBeInTheDocument();
  });

  it('moves the event to another venue', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(rock());
    vi.mocked(events.updateEvent).mockResolvedValue(rock());
    vi.mocked(events.listEvents).mockResolvedValue([rock()]);
    const { user } = renderApp('/admin/events/e-rock/edit');

    await user.click(await screen.findByRole('combobox', { name: /^venue$/i }));
    await user.click(screen.getByRole('option', { name: /Eden Gardens/ }));
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    expect(events.updateEvent).toHaveBeenCalledWith('e-rock', { venueId: 'v-eden' });
  });

  it('says so when nothing changed', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(rock());
    const { user } = renderApp('/admin/events/e-rock/edit');

    await user.click(await screen.findByRole('button', { name: /save changes/i }));

    expect(screen.getByRole('status')).toHaveTextContent('No changes to save.');
    expect(events.updateEvent).not.toHaveBeenCalled();
  });

  it('shows the server refusal for a started event', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(rock());
    vi.mocked(events.updateEvent).mockRejectedValue(
      new ApiError(
        409,
        'EVENT_STARTED',
        'The event has already started; it can no longer be changed.',
      ),
    );
    const { user } = renderApp('/admin/events/e-rock/edit');

    await user.type(await screen.findByLabelText(/^name/i), '!');
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('can no longer be changed');
  });
});

describe('delete and add seats (FR-FE-11/12)', () => {
  it('deletes after confirmation explaining that bookings stay valid', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([rock()]);
    vi.mocked(events.deleteEvent).mockResolvedValue(undefined);
    const { user } = renderApp('/admin');

    await user.click(
      within(await screen.findByRole('row', { name: /Rock Night/ })).getByRole('button', {
        name: /delete/i,
      }),
    );
    const dialog = screen.getByRole('dialog', { name: /delete rock night/i });
    expect(dialog).toHaveTextContent(/existing bookings stay valid/i);
    await user.click(within(dialog).getByRole('button', { name: /delete event/i }));

    expect(events.deleteEvent).toHaveBeenCalledWith('e-rock');
    await waitFor(() =>
      expect(screen.queryByRole('row', { name: /Rock Night/ })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Rock Night was deleted.');
  });

  it('adds seats and updates the row', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([rock()]);
    vi.mocked(events.addSeats).mockResolvedValue({ ...rock(), seatsAvailable: 170 });
    const { user } = renderApp('/admin');

    await user.click(
      within(await screen.findByRole('row', { name: /Rock Night/ })).getByRole('button', {
        name: /add seats/i,
      }),
    );
    const dialog = screen.getByRole('dialog', { name: /add seats/i });
    await user.type(within(dialog).getByLabelText(/seats to add/i), '50');
    await user.click(within(dialog).getByRole('button', { name: /^add seats$/i }));

    expect(events.addSeats).toHaveBeenCalledWith('e-rock', 50);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(row('Rock Night')).toHaveTextContent('170');
  });

  it.each([
    ['0', 'Add at least 1 seat.'],
    ['2.5', 'Enter a whole number of seats.'],
  ])('rejects %s seats before calling the API', async (value, message) => {
    vi.mocked(events.listEvents).mockResolvedValue([rock()]);
    const { user } = renderApp('/admin');

    await user.click(
      within(await screen.findByRole('row', { name: /Rock Night/ })).getByRole('button', {
        name: /add seats/i,
      }),
    );
    const dialog = screen.getByRole('dialog', { name: /add seats/i });
    await user.type(within(dialog).getByLabelText(/seats to add/i), value);
    await user.click(within(dialog).getByRole('button', { name: /^add seats$/i }));

    expect(within(dialog).getByText(message)).toBeInTheDocument();
    expect(events.addSeats).not.toHaveBeenCalled();
  });

  it('shows the capacity limit refusal from the server', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([rock()]);
    vi.mocked(events.addSeats).mockRejectedValue(
      new ApiError(
        409,
        'SEAT_LIMIT_EXCEEDED',
        "Adding 5 seats would raise the event's capacity above the limit.",
      ),
    );
    const { user } = renderApp('/admin');

    await user.click(
      within(await screen.findByRole('row', { name: /Rock Night/ })).getByRole('button', {
        name: /add seats/i,
      }),
    );
    const dialog = screen.getByRole('dialog', { name: /add seats/i });
    await user.type(within(dialog).getByLabelText(/seats to add/i), '5');
    await user.click(within(dialog).getByRole('button', { name: /^add seats$/i }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('above the limit');
  });
});

describe('admin dashboard, live (FR-LIVE-02, ADR-022)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('updates seats left as customers book', async () => {
    FakeEventSource.reset();
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.mocked(events.listEvents).mockResolvedValue([rock()]);
    renderApp('/admin');
    await screen.findByRole('row', { name: /Rock Night/ });
    const source = FakeEventSource.latest();
    source.open();
    source.emit('snapshot', [{ id: 'e-rock', seatsAvailable: rock().seatsAvailable }]);

    source.emit('seats', { id: 'e-rock', seatsAvailable: 7, removed: false });

    expect(
      within(screen.getByRole('row', { name: /Rock Night/ })).getByText('7'),
    ).toBeInTheDocument();
  });
});
