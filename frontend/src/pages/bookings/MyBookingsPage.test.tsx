import type { Booking } from '../../api/types';
import { deferred } from '../../test/deferred';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as bookings from '../../api/bookings';
import { ApiError } from '../../api/client';
import { signedIn } from '../../test/api-mocks';
import { NOW, aBooking, aSession } from '../../test/fixtures';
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

const item = (name: string) => screen.getByRole('article', { name });

describe('My Bookings (FR-FE-07)', () => {
  it('lists the bookings with tickets, booking-time price, total and status', async () => {
    const items = [
      aBooking(
        { id: 'b-1', tickets: 3, unitPrice: '19.99', totalPrice: '59.97' },
        { name: 'Rock Night' },
      ),
      aBooking(
        {
          id: 'b-2',
          status: 'cancelled',
          cancellable: false,
          cancelledAt: '2027-01-12T09:00:00.000Z',
        },
        { id: 'e-2', name: 'Jazz Evening' },
      ),
    ];
    const pending = deferred<Booking[]>();
    vi.mocked(bookings.getMyBookings).mockReturnValue(pending.promise);

    renderApp('/bookings');

    expect(
      await screen.findByRole('status', { name: /loading your bookings/i }),
    ).toBeInTheDocument();
    pending.resolve(items);
    const rock = await screen.findByRole('article', { name: 'Rock Night' });
    expect(rock).toHaveTextContent('City Arena, Mumbai');
    expect(rock).toHaveTextContent('3 tickets');
    expect(rock).toHaveTextContent('₹19.99 per ticket');
    expect(rock).toHaveTextContent('₹59.97');
    expect(rock).toHaveTextContent('Confirmed');
    expect(item('Jazz Evening')).toHaveTextContent('Cancelled');
    expect(
      within(item('Jazz Evening')).queryByRole('button', { name: /cancel/i }),
    ).not.toBeInTheDocument();
  });

  it('labels bookings of removed events "Event removed" (EC-ME-07, ISS-02)', async () => {
    vi.mocked(bookings.getMyBookings).mockResolvedValue([
      aBooking({}, { name: 'Gone Gig', removed: true }),
    ]);

    renderApp('/bookings');

    expect(await screen.findByRole('article', { name: 'Gone Gig' })).toHaveTextContent(
      'Event removed',
    );
    expect(within(item('Gone Gig')).getByRole('button', { name: /cancel booking/i })).toBeEnabled();
  });

  it('offers Cancel only when the server says the booking is cancellable (FR-FE-08, EC-FE-07)', async () => {
    vi.mocked(bookings.getMyBookings).mockResolvedValue([
      aBooking({ id: 'b-1', cancellable: true }, { name: 'Future' }),
      aBooking(
        { id: 'b-2', cancellable: false },
        { id: 'e-2', name: 'Past', startsAt: '2027-01-01T10:00:00.000Z' },
      ),
    ]);

    renderApp('/bookings');

    expect(
      within(await screen.findByRole('article', { name: 'Future' })).getByRole('button', {
        name: /cancel booking/i,
      }),
    ).toBeInTheDocument();
    expect(
      within(item('Past')).queryByRole('button', { name: /cancel booking/i }),
    ).not.toBeInTheDocument();
    expect(item('Past')).toHaveTextContent(/event has started/i);
  });

  it('shows an empty state with a link to the events (EC-ME-04)', async () => {
    vi.mocked(bookings.getMyBookings).mockResolvedValue([]);

    renderApp('/bookings');

    expect(await screen.findByRole('heading', { name: /no plans yet/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /find something to do/i })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('shows an error with Try again', async () => {
    vi.mocked(bookings.getMyBookings)
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong.'))
      .mockResolvedValueOnce([aBooking({}, { name: 'Rock Night' })]);
    const { user } = renderApp('/bookings');

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong.');
    await user.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByRole('article', { name: 'Rock Night' })).toBeInTheDocument();
  });
});

describe('cancellation (FR-FE-08)', () => {
  async function openCancel() {
    vi.mocked(bookings.getMyBookings).mockResolvedValue([
      aBooking({ id: 'b-1', tickets: 2, totalPrice: '99.80' }, { name: 'Rock Night' }),
    ]);
    const view = renderApp('/bookings');
    await view.user.click(
      within(await screen.findByRole('article', { name: 'Rock Night' })).getByRole('button', {
        name: /cancel booking/i,
      }),
    );
    return { ...view, dialog: screen.getByRole('dialog', { name: /cancel this booking/i }) };
  }

  it('asks for confirmation, cancels and shows the booking as cancelled', async () => {
    vi.mocked(bookings.cancelBooking).mockResolvedValue(
      aBooking(
        {
          id: 'b-1',
          tickets: 2,
          status: 'cancelled',
          cancellable: false,
          cancelledAt: NOW.toISOString(),
        },
        { name: 'Rock Night' },
      ),
    );
    const { dialog, user } = await openCancel();

    expect(dialog).toHaveTextContent('Rock Night');
    expect(dialog).toHaveTextContent('2 tickets');
    await user.click(within(dialog).getByRole('button', { name: /yes, cancel/i }));

    expect(bookings.cancelBooking).toHaveBeenCalledWith('b-1', 2);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(item('Rock Night')).toHaveTextContent('Cancelled');
    expect(
      within(item('Rock Night')).queryByRole('button', { name: /cancel booking/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/booking cancelled/i);
  });

  it('keeps the booking when the user changes their mind', async () => {
    const { dialog, user } = await openCancel();

    await user.click(within(dialog).getByRole('button', { name: /keep my seats/i }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(bookings.cancelBooking).not.toHaveBeenCalled();
  });

  it('shows the server refusal and reloads the list', async () => {
    vi.mocked(bookings.cancelBooking).mockRejectedValue(
      new ApiError(
        409,
        'EVENT_STARTED',
        'The event has already started; the booking can no longer be cancelled.',
      ),
    );
    const { dialog, user } = await openCancel();

    await user.click(within(dialog).getByRole('button', { name: /yes, cancel/i }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('already started');
    await waitFor(() => expect(bookings.getMyBookings).toHaveBeenCalledTimes(2));
  });

  it('disables the confirm button while cancelling (EC-FE-08)', async () => {
    vi.mocked(bookings.cancelBooking).mockReturnValue(new Promise(() => undefined));
    const { dialog, user } = await openCancel();

    await user.click(within(dialog).getByRole('button', { name: /yes, cancel/i }));

    expect(within(dialog).getByRole('button', { name: /cancelling…/i })).toBeDisabled();
  });
});

describe('partial cancellation (FR-FE-23, ADR-027)', () => {
  const five = () =>
    aBooking(
      { id: 'b-5', tickets: 5, unitPrice: '49.90', totalPrice: '249.50' },
      { name: 'Big Night' },
    );

  async function openFive() {
    vi.mocked(bookings.getMyBookings).mockResolvedValue([five()]);
    const view = renderApp('/bookings');
    await view.user.click(
      within(await screen.findByRole('article', { name: 'Big Night' })).getByRole('button', {
        name: /cancel booking/i,
      }),
    );
    return { ...view, dialog: screen.getByRole('dialog', { name: /cancel/i }) };
  }

  it('asks how many tickets, all by default', async () => {
    const { dialog } = await openFive();

    expect(within(dialog).getByRole('spinbutton', { name: 'Tickets to cancel' })).toHaveValue(5);
    expect(dialog).toHaveTextContent('Cancel 5 of 5 tickets · ₹249.50');
  });

  it('cancels part of the booking and shows what is left', async () => {
    vi.mocked(bookings.cancelBooking).mockResolvedValue({
      ...five(),
      cancelledTickets: 2,
      confirmedTickets: 3,
      confirmedTotal: '149.70',
      cancellations: [{ tickets: 2, value: '99.80', cancelledAt: NOW.toISOString() }],
    });
    const { dialog, user } = await openFive();
    const count = within(dialog).getByRole('spinbutton', { name: 'Tickets to cancel' });

    await user.clear(count);
    await user.type(count, '2');
    expect(dialog).toHaveTextContent('Cancel 2 of 5 tickets · ₹99.80');
    await user.click(within(dialog).getByRole('button', { name: /yes, cancel 2 tickets/i }));

    expect(bookings.cancelBooking).toHaveBeenCalledWith('b-5', 2);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const stub = item('Big Night');
    expect(stub).toHaveTextContent('3 of 5 tickets confirmed · 2 cancelled');
    expect(stub).toHaveTextContent('₹149.70');
    expect(stub).not.toHaveTextContent('Void');
    expect(within(stub).getByRole('button', { name: /cancel booking/i })).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      '2 tickets cancelled. Those seats are back on sale for someone else.',
    );
  });

  it.each([
    ['0', '0'],
    ['more than are left', '6'],
    ['empty', ''],
  ])('refuses %s and says what is allowed', async (_label, typed) => {
    const { dialog, user } = await openFive();
    const count = within(dialog).getByRole('spinbutton', { name: 'Tickets to cancel' });

    await user.clear(count);
    if (typed) await user.type(count, typed);

    expect(within(dialog).getByText('Choose from 1 to 5 tickets.')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Big Night · 5 tickets confirmed');
    expect(within(dialog).getByRole('button', { name: /yes, cancel/i })).toBeDisabled();
  });

  it('asks no count when one ticket is left', async () => {
    vi.mocked(bookings.getMyBookings).mockResolvedValue([
      aBooking(
        {
          id: 'b-1',
          tickets: 3,
          cancelledTickets: 2,
          confirmedTickets: 1,
          confirmedTotal: '49.90',
        },
        { name: 'Last Seat' },
      ),
    ]);
    vi.mocked(bookings.cancelBooking).mockReturnValue(new Promise(() => undefined));
    const { user } = renderApp('/bookings');
    await user.click(
      within(await screen.findByRole('article', { name: 'Last Seat' })).getByRole('button', {
        name: /cancel booking/i,
      }),
    );
    const dialog = screen.getByRole('dialog', { name: /cancel/i });

    expect(within(dialog).queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(dialog).toHaveTextContent('1 ticket · ₹49.90');
    await user.click(within(dialog).getByRole('button', { name: /yes, cancel/i }));
    expect(bookings.cancelBooking).toHaveBeenCalledWith('b-1', 1);
  });

  it('counts only confirmed tickets as seats held', async () => {
    vi.mocked(bookings.getMyBookings).mockResolvedValue([
      aBooking({ id: 'b-1', tickets: 5, cancelledTickets: 2, confirmedTickets: 3 }),
    ]);

    renderApp('/bookings');

    expect(await screen.findByText(/1 active · 3 seats held/i)).toBeInTheDocument();
  });
});
