import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import * as events from '../../api/events';
import * as waitlist from '../../api/waitlist';
import { signedIn } from '../../test/api-mocks';
import { NOW, aSession, aWaitlistEntry, anAdmin, anEvent } from '../../test/fixtures';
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

const soldOut = () => anEvent({ id: 'e-full', name: 'Full House', seatsAvailable: 0 });
const joinButton = () => screen.findByRole('button', { name: /join the waitlist/i });

describe('joining the waitlist from a sold-out event (FR-FE-20)', () => {
  it('offers the waitlist on a sold-out event, next to the disabled Book button', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(soldOut());

    renderApp('/events/e-full');

    expect(await joinButton()).toBeEnabled();
    expect(screen.getByRole('button', { name: /sold out/i })).toBeDisabled();
  });

  it('joins and shows the place in line, without promising a ticket', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(soldOut());
    vi.mocked(waitlist.joinWaitlist).mockResolvedValue(aWaitlistEntry({ position: 4 }));
    const { user } = renderApp('/events/e-full');

    await user.click(await joinButton());

    expect(waitlist.joinWaitlist).toHaveBeenCalledWith('e-full');
    const status = await screen.findByRole('status', { name: /waitlist/i });
    expect(status).toHaveTextContent(/you're on the waitlist/i);
    expect(status).toHaveTextContent(/#4 in line/i);
    expect(status).toHaveTextContent(/email/i);
    expect(status).toHaveTextContent(/not held/i);
    expect(status).not.toHaveTextContent(/reserved for you|guaranteed/i);
    expect(within(status).getByRole('link', { name: /my waitlist/i })).toHaveAttribute(
      'href',
      '/waitlist',
    );
    expect(screen.queryByRole('button', { name: /join the waitlist/i })).not.toBeInTheDocument();
  });

  it('disables the button while joining', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(soldOut());
    vi.mocked(waitlist.joinWaitlist).mockReturnValue(new Promise(() => undefined));
    const { user } = renderApp('/events/e-full');

    await user.click(await joinButton());

    expect(screen.getByRole('button', { name: /joining/i })).toBeDisabled();
  });

  it('says so when the customer is already on the waitlist', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(soldOut());
    vi.mocked(waitlist.joinWaitlist).mockRejectedValue(
      new ApiError(409, 'ALREADY_ON_WAITLIST', "You're already on the waitlist for this event."),
    );
    const { user } = renderApp('/events/e-full');

    await user.click(await joinButton());

    const status = await screen.findByRole('status', { name: /waitlist/i });
    expect(status).toHaveTextContent(/already on the waitlist/i);
    expect(within(status).getByRole('link', { name: /my waitlist/i })).toHaveAttribute(
      'href',
      '/waitlist',
    );
  });

  it('reloads the event when seats came back meanwhile (SEATS_AVAILABLE)', async () => {
    vi.mocked(events.getEvent)
      .mockResolvedValueOnce(soldOut())
      .mockResolvedValue(anEvent({ id: 'e-full', name: 'Full House', seatsAvailable: 2 }));
    vi.mocked(waitlist.joinWaitlist).mockRejectedValue(
      new ApiError(
        409,
        'SEATS_AVAILABLE',
        "This event isn't sold out, so there's no waitlist right now.",
      ),
    );
    const { user } = renderApp('/events/e-full');

    await user.click(await joinButton());

    expect(await screen.findByRole('button', { name: /book tickets/i })).toBeEnabled();
    expect(screen.getByText(/isn't sold out/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /join the waitlist/i })).not.toBeInTheDocument();
  });

  it('shows other errors and lets the customer try again', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(soldOut());
    vi.mocked(waitlist.joinWaitlist)
      .mockRejectedValueOnce(
        new ApiError(
          409,
          'WAITLIST_LIMIT_EXCEEDED',
          'You can be on at most 50 waitlists at a time.',
        ),
      )
      .mockResolvedValue(aWaitlistEntry());
    const { user } = renderApp('/events/e-full');

    await user.click(await joinButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(/at most 50 waitlists/i);

    await user.click(await joinButton());
    await waitFor(() => expect(waitlist.joinWaitlist).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('status', { name: /waitlist/i })).toBeInTheDocument();
  });

  it.each([
    ['an event with seats', anEvent({ seatsAvailable: 5 })],
    ['a started event', anEvent({ seatsAvailable: 0, startsAt: '2027-01-14T10:00:00.000Z' })],
  ])('offers no waitlist on %s', async (_case, event) => {
    vi.mocked(events.getEvent).mockResolvedValue(event);

    renderApp('/events/e-1');

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /join the waitlist/i })).not.toBeInTheDocument();
  });
});

describe('admins and the waitlist (AMB-36)', () => {
  beforeEach(() => {
    signedIn(aSession(anAdmin()));
  });

  it('lets an admin join, says they will not be notified, and still never shows Book', async () => {
    vi.mocked(events.getEvent).mockResolvedValue(soldOut());
    vi.mocked(waitlist.joinWaitlist).mockResolvedValue(
      aWaitlistEntry({ position: null, notificationEligible: false }),
    );
    const { user } = renderApp('/events/e-full');

    expect(await screen.findByText(/admin accounts can't book tickets/i)).toBeInTheDocument();
    await user.click(await joinButton());

    const status = await screen.findByRole('status', { name: /waitlist/i });
    expect(status).toHaveTextContent(/won't be notified/i);
    expect(status).not.toHaveTextContent(/in line/i);
    expect(screen.queryByRole('button', { name: /book/i })).not.toBeInTheDocument();
  });
});
