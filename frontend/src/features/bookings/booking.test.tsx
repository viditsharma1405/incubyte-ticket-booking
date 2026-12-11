import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as bookings from '../../api/bookings';
import { ApiError } from '../../api/client';
import * as events from '../../api/events';
import { signedIn } from '../../test/api-mocks';
import { NOW, aBooking, aSession, anAdmin, anEvent } from '../../test/fixtures';
import { renderApp } from '../../test/render';

vi.mock('../../api/auth');
vi.mock('../../api/events');
vi.mock('../../api/bookings');
vi.mock('../../api/health');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  signedIn(aSession());
});

afterEach(() => {
  vi.useRealTimers();
});

const rock = () =>
  anEvent({ id: 'e-rock', name: 'Rock Night', ticketPrice: '49.90', seatsAvailable: 120 });

async function openBookingFromList() {
  vi.mocked(events.listEvents).mockResolvedValue([rock()]);
  const view = renderApp('/');
  await view.user.click(await screen.findByRole('button', { name: 'Book Rock Night' }));
  return { ...view, dialog: screen.getByRole('dialog', { name: /book tickets/i }) };
}

describe('booking from the event list (FR-FE-05)', () => {
  it('opens a dialog with the event, one ticket preselected and the estimated total', async () => {
    const { dialog, user } = await openBookingFromList();

    expect(dialog).toHaveTextContent('Rock Night');
    const quantity = within(dialog).getByLabelText(/number of tickets/i);
    expect(quantity).toHaveValue(1);
    expect(quantity).toHaveFocus();
    await user.clear(quantity);
    await user.type(quantity, '3');
    expect(dialog).toHaveTextContent('₹149.70');
  });

  it('books, then shows the confirmation with the price stored by the server', async () => {
    vi.mocked(bookings.createBooking).mockResolvedValue(
      aBooking(
        { id: 'b-9', tickets: 3, unitPrice: '49.90', totalPrice: '149.70' },
        { name: 'Rock Night' },
      ),
    );
    const { dialog, user } = await openBookingFromList();

    const quantity = within(dialog).getByLabelText(/number of tickets/i);
    await user.clear(quantity);
    await user.type(quantity, '3');
    await user.click(within(dialog).getByRole('button', { name: /confirm booking/i }));

    expect(bookings.createBooking).toHaveBeenCalledWith('e-rock', 3);
    const confirmed = await screen.findByRole('dialog', { name: /booking confirmed/i });
    expect(confirmed).toHaveTextContent('3 tickets');
    expect(confirmed).toHaveTextContent('₹49.90 per ticket');
    expect(confirmed).toHaveTextContent('₹149.70');
    expect(within(confirmed).getByRole('link', { name: /view my bookings/i })).toHaveAttribute(
      'href',
      '/bookings',
    );

    await user.click(within(confirmed).getByRole('button', { name: /done/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Rock Night' })).toHaveTextContent('117 seats left');
  });

  it.each([
    ['0', 'Book at least 1 ticket.'],
    ['1.5', 'Enter a whole number of tickets.'],
    ['121', 'Only 120 seats are available.'],
    ['', 'Enter the number of tickets.'],
  ])('rejects "%s" before calling the API (EC-FE-03)', async (value, message) => {
    const { dialog, user } = await openBookingFromList();

    const quantity = within(dialog).getByLabelText(/number of tickets/i);
    await user.clear(quantity);
    if (value) await user.type(quantity, value);
    await user.click(within(dialog).getByRole('button', { name: /confirm booking/i }));

    expect(within(dialog).getByText(message)).toBeInTheDocument();
    expect(quantity).toHaveAttribute('aria-invalid', 'true');
    expect(bookings.createBooking).not.toHaveBeenCalled();
  });

  it('shows the server refusal and refreshes the seat counts (EC-FE-04)', async () => {
    vi.mocked(bookings.createBooking).mockRejectedValue(
      new ApiError(409, 'INSUFFICIENT_SEATS', 'Only 2 seats are available for this event.'),
    );
    const { dialog, user } = await openBookingFromList();

    await user.click(within(dialog).getByRole('button', { name: /confirm booking/i }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Only 2 seats are available for this event.',
    );
    await waitFor(() => expect(events.listEvents).toHaveBeenCalledTimes(2));
  });

  it('disables the confirm button while booking (EC-FE-08)', async () => {
    vi.mocked(bookings.createBooking).mockReturnValue(new Promise(() => undefined));
    const { dialog, user } = await openBookingFromList();

    await user.click(within(dialog).getByRole('button', { name: /confirm booking/i }));

    expect(within(dialog).getByRole('button', { name: /booking…/i })).toBeDisabled();
  });

  it('closes with Escape without booking', async () => {
    const { user } = await openBookingFromList();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(bookings.createBooking).not.toHaveBeenCalled();
  });
});

describe('event details page', () => {
  it('shows the event and books from it', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(rock());
    vi.mocked(bookings.createBooking).mockResolvedValue(
      aBooking({ tickets: 1, totalPrice: '49.90' }),
    );
    const { user } = renderApp('/events/e-rock');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Rock Night' }),
    ).toBeInTheDocument();
    expect(events.getEvent).toHaveBeenCalledWith('e-rock');
    expect(screen.getByText('City Arena, Mumbai')).toBeInTheDocument();
    expect(screen.getByText('120 seats left')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /book tickets/i }));
    await user.click(screen.getByRole('button', { name: /confirm booking/i }));

    expect(await screen.findByRole('dialog', { name: /booking confirmed/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /done/i }));
    expect(screen.getByText('119 seats left')).toBeInTheDocument();
  });

  it('explains a sold-out event and offers no booking (FR-FE-06)', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(
      anEvent({ name: 'Full House', seatsAvailable: 0 }),
    );

    renderApp('/events/e-1');

    expect(await screen.findByRole('button', { name: /sold out/i })).toBeDisabled();
    expect(screen.getByText(/all seats for this event have been booked/i)).toBeInTheDocument();
  });

  it('explains an event that has already started', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(
      anEvent({ name: 'Yesterday', startsAt: '2027-01-14T10:00:00.000Z' }),
    );

    renderApp('/events/e-1');

    expect(await screen.findByRole('button', { name: /booking closed/i })).toBeDisabled();
    expect(screen.getByText(/this event has already started/i)).toBeInTheDocument();
  });

  it('shows a not-found state for a missing or removed event', async () => {
    vi.mocked(events.getEvent).mockRejectedValue(
      new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found.'),
    );

    renderApp('/events/gone');

    expect(await screen.findByRole('heading', { name: /event not found/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to events/i })).toHaveAttribute('href', '/');
  });
});

describe('admins cannot book (AMB-18 revised)', () => {
  beforeEach(() => {
    signedIn(aSession(anAdmin()));
  });

  it('shows admins event cards without a Book button', async () => {
    vi.mocked(events.listEvents).mockResolvedValue([rock()]);

    renderApp('/');

    const card = await screen.findByRole('article', { name: 'Rock Night' });
    expect(within(card).queryByRole('button', { name: /book/i })).not.toBeInTheDocument();
    expect(within(card).getByRole('link', { name: /details/i })).toBeInTheDocument();
  });

  it('explains on the details page that admin accounts cannot book, with an edit link', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(rock());

    renderApp('/events/e-rock');

    expect(await screen.findByText(/admin accounts can't book tickets/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /book tickets/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /edit event/i })).toHaveAttribute(
      'href',
      '/admin/events/e-rock/edit',
    );
  });
});
