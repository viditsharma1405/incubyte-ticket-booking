import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import * as events from '../../api/events';
import { signedIn } from '../../test/api-mocks';
import { NOW, aSession, anAdmin, anEvent } from '../../test/fixtures';
import { renderApp } from '../../test/render';

vi.mock('../../api/auth');
vi.mock('../../api/events');
vi.mock('../../api/bookings');
vi.mock('../../api/health');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  signedIn(aSession(anAdmin()));
});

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
  it('validates the fields before calling the API', async () => {
    const { user } = renderApp('/admin/events/new');

    await user.click(await screen.findByRole('button', { name: /create event/i }));

    for (const message of [
      'Enter a code of 2–30 letters, digits or hyphens.',
      'Enter a name.',
      'Enter a venue.',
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

  it('creates the event and returns to the dashboard with a confirmation', async () => {
    vi.mocked(events.createEvent).mockResolvedValue(rock());
    vi.mocked(events.listEvents).mockResolvedValue([rock()]);
    const { user } = renderApp('/admin/events/new');

    await user.type(await screen.findByLabelText(/^code/i), 'rock-2027');
    await user.type(screen.getByLabelText(/^name/i), 'Rock Night');
    await user.type(screen.getByLabelText(/venue/i), 'City Arena');
    await user.selectOptions(screen.getByLabelText(/category/i), 'concert');
    await user.type(screen.getByLabelText(/date and time/i), '2027-03-01T19:30');
    await user.type(screen.getByLabelText(/ticket price/i), '49.9');
    await user.type(screen.getByLabelText(/^seats/i), '120');
    await user.click(screen.getByRole('button', { name: /create event/i }));

    expect(events.createEvent).toHaveBeenCalledWith({
      code: 'rock-2027',
      name: 'Rock Night',
      venue: 'City Arena',
      category: 'concert',
      startsAt: new Date(2027, 2, 1, 19, 30).toISOString(),
      ticketPrice: '49.9',
      seatsAvailable: 120,
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: /manage events/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Rock Night was created.');
  });

  it('shows a taken event code next to the code field', async () => {
    vi.mocked(events.createEvent).mockRejectedValue(
      new ApiError(
        409,
        'EVENT_CODE_TAKEN',
        'Event code ROCK-2027 is already used by an existing or removed event.',
      ),
    );
    const { user } = renderApp('/admin/events/new');

    await user.type(await screen.findByLabelText(/^code/i), 'ROCK-2027');
    await user.type(screen.getByLabelText(/^name/i), 'Rock');
    await user.type(screen.getByLabelText(/venue/i), 'Hall');
    await user.selectOptions(screen.getByLabelText(/category/i), 'concert');
    await user.type(screen.getByLabelText(/date and time/i), '2027-03-01T19:30');
    await user.type(screen.getByLabelText(/ticket price/i), '10');
    await user.type(screen.getByLabelText(/^seats/i), '5');
    await user.click(screen.getByRole('button', { name: /create event/i }));

    expect(
      await screen.findByText(
        'Event code ROCK-2027 is already used by an existing or removed event.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^code/i)).toHaveAttribute('aria-invalid', 'true');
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
    expect(screen.getByLabelText(/date and time/i)).toHaveValue('2027-03-01T19:30');
    expect(screen.queryByLabelText(/^seats/i)).not.toBeInTheDocument();
    await user.clear(price);
    await user.type(price, '55');
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    expect(events.updateEvent).toHaveBeenCalledWith('e-rock', { ticketPrice: '55' });
    expect(await screen.findByRole('status')).toHaveTextContent('Rock Night was updated.');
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
