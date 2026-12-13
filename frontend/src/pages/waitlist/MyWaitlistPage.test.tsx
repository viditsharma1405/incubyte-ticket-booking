import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import type { WaitlistEntry } from '../../api/types';
import * as waitlist from '../../api/waitlist';
import { signedIn } from '../../test/api-mocks';
import { deferred } from '../../test/deferred';
import { NOW, aSession, aWaitlistEntry, anAdmin } from '../../test/fixtures';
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

const item = (name: string) => screen.getByRole('article', { name });

describe('My Waitlist (FR-FE-21)', () => {
  it('is in the main navigation for customers', async () => {
    vi.mocked(waitlist.getMyWaitlist).mockResolvedValue([]);
    renderApp('/');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'My Waitlist' })).toHaveAttribute(
      'href',
      '/waitlist',
    );
  });

  it('shows a loading state, then each entry with its status', async () => {
    const pending = deferred<WaitlistEntry[]>();
    vi.mocked(waitlist.getMyWaitlist).mockReturnValue(pending.promise);

    renderApp('/waitlist');

    expect(
      await screen.findByRole('status', { name: /loading your waitlist/i }),
    ).toBeInTheDocument();
    pending.resolve([
      aWaitlistEntry({ id: 'w-1', position: 2 }, { name: 'Rock Night' }),
      aWaitlistEntry(
        {
          id: 'w-2',
          status: 'notified',
          position: null,
          notifiedAt: '2027-01-15T09:50:00.000Z',
          notificationExpiresAt: '2027-01-15T10:20:00.000Z',
        },
        { id: 'e-2', name: 'Jazz Evening' },
      ),
      aWaitlistEntry({ id: 'w-3', status: 'expired', position: null }, { name: 'Old Gig' }),
    ]);

    expect(await screen.findByRole('article', { name: 'Rock Night' })).toHaveTextContent(
      /#2 in line/i,
    );
    expect(item('Rock Night')).toHaveTextContent('City Arena, Mumbai');

    const jazz = item('Jazz Evening');
    expect(jazz).toHaveTextContent(/tickets are available/i);
    expect(jazz).toHaveTextContent(/first in line for 20 more minutes/i);
    expect(jazz).toHaveTextContent(/not held/i);
    expect(jazz).not.toHaveTextContent(/reserved/i);
    expect(within(jazz).getByRole('link', { name: /book now/i })).toHaveAttribute(
      'href',
      '/events/e-2',
    );

    expect(item('Old Gig')).toHaveTextContent(/your turn ended/i);
  });

  it('labels every final status and offers Leave only on active entries', async () => {
    vi.mocked(waitlist.getMyWaitlist).mockResolvedValue([
      aWaitlistEntry({ id: 'a', status: 'booked', position: null }, { name: 'Booked Gig' }),
      aWaitlistEntry({ id: 'b', status: 'left', position: null }, { name: 'Left Gig' }),
      aWaitlistEntry({ id: 'c', status: 'closed', position: null }, { name: 'Closed Gig' }),
      aWaitlistEntry({ id: 'd', status: 'waiting' }, { name: 'Waiting Gig' }),
    ]);

    renderApp('/waitlist');

    expect(await screen.findByRole('article', { name: 'Booked Gig' })).toHaveTextContent(/booked/i);
    expect(item('Left Gig')).toHaveTextContent(/you left/i);
    expect(item('Closed Gig')).toHaveTextContent(/closed/i);
    for (const name of ['Booked Gig', 'Left Gig', 'Closed Gig']) {
      expect(within(item(name)).queryByRole('button', { name: /leave/i })).not.toBeInTheDocument();
    }
    expect(within(item('Waiting Gig')).getByRole('button', { name: /leave/i })).toBeEnabled();
  });

  it('marks entries of removed events', async () => {
    vi.mocked(waitlist.getMyWaitlist).mockResolvedValue([
      aWaitlistEntry({ status: 'closed', position: null }, { name: 'Gone Gig', removed: true }),
    ]);
    renderApp('/waitlist');
    expect(await screen.findByRole('article', { name: 'Gone Gig' })).toHaveTextContent(
      'Event removed',
    );
  });

  it('leaves the waitlist and updates the entry', async () => {
    vi.mocked(waitlist.getMyWaitlist).mockResolvedValue([
      aWaitlistEntry({ id: 'w-1' }, { name: 'Rock Night' }),
    ]);
    const leaving = deferred<undefined>();
    vi.mocked(waitlist.leaveWaitlist).mockReturnValue(leaving.promise);
    const { user } = renderApp('/waitlist');

    await user.click(
      within(await screen.findByRole('article', { name: 'Rock Night' })).getByRole('button', {
        name: /leave/i,
      }),
    );
    expect(within(item('Rock Night')).getByRole('button', { name: /leaving/i })).toBeDisabled();
    leaving.resolve(undefined);

    expect(await screen.findByText(/you've left the waitlist for rock night/i)).toBeInTheDocument();
    expect(waitlist.leaveWaitlist).toHaveBeenCalledWith('w-1');
    expect(item('Rock Night')).toHaveTextContent(/you left/i);
    expect(within(item('Rock Night')).queryByRole('button', { name: /leave/i })).toBeNull();
  });

  it('shows a failed leave and reloads the list', async () => {
    vi.mocked(waitlist.getMyWaitlist).mockResolvedValue([
      aWaitlistEntry({ id: 'w-1' }, { name: 'Rock Night' }),
    ]);
    vi.mocked(waitlist.leaveWaitlist).mockRejectedValue(
      new ApiError(409, 'WAITLIST_ENTRY_NOT_ACTIVE', 'This waitlist entry has already ended.'),
    );
    const { user } = renderApp('/waitlist');

    await user.click(
      within(await screen.findByRole('article', { name: 'Rock Night' })).getByRole('button', {
        name: /leave/i,
      }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/already ended/i);
    await waitFor(() => expect(waitlist.getMyWaitlist).toHaveBeenCalledTimes(2));
  });

  it('has an empty state pointing to the events', async () => {
    vi.mocked(waitlist.getMyWaitlist).mockResolvedValue([]);
    renderApp('/waitlist');
    expect(
      await screen.findByRole('heading', { name: /not on any waitlists/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /browse events/i })).toHaveAttribute('href', '/');
  });

  it('shows a load error with a retry', async () => {
    vi.mocked(waitlist.getMyWaitlist)
      .mockRejectedValueOnce(new ApiError(503, 'SERVICE_UNAVAILABLE', 'Try again shortly.'))
      .mockResolvedValue([]);
    const { user } = renderApp('/waitlist');

    expect(await screen.findByRole('alert')).toHaveTextContent(/try again shortly/i);
    await user.click(screen.getByRole('button', { name: /try again/i }));

    expect(
      await screen.findByRole('heading', { name: /not on any waitlists/i }),
    ).toBeInTheDocument();
  });
});

describe('My Waitlist for admins (AMB-36)', () => {
  beforeEach(() => {
    signedIn(aSession(anAdmin()));
  });

  it('is not in the admin navigation, but the page still explains admins are never notified', async () => {
    vi.mocked(waitlist.getMyWaitlist).mockResolvedValue([
      aWaitlistEntry({ position: null, notificationEligible: false }, { name: 'Rock Night' }),
    ]);

    renderApp('/waitlist');

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'My Waitlist' })).not.toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Admin' })).toBeInTheDocument();
    expect(await screen.findByText(/admin accounts can't book/i)).toBeInTheDocument();
    const rock = await screen.findByRole('article', { name: 'Rock Night' });
    expect(rock).toHaveTextContent(/won't be notified/i);
    expect(rock).not.toHaveTextContent(/in line/i);
    expect(within(rock).queryByRole('link', { name: /book/i })).not.toBeInTheDocument();
    expect(within(rock).getByRole('button', { name: /leave/i })).toBeEnabled();
  });
});

describe('live updates (FR-FE-24, ADR-028)', () => {
  beforeEach(() => {
    FakeEventSource.reset();
    vi.stubGlobal('EventSource', FakeEventSource);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function liveWaitlist() {
    vi.mocked(waitlist.getMyWaitlist).mockResolvedValue([
      aWaitlistEntry({ status: 'waiting', position: 2 }, { name: 'Rock Night' }),
    ]);
    renderApp('/waitlist');
    expect(await screen.findByRole('article', { name: 'Rock Night' })).toHaveTextContent('#2');
    const source = FakeEventSource.latest();
    source.open();
    return source;
  }

  it('shows the new status as soon as the stream sends it, without reloading', async () => {
    const source = await liveWaitlist();

    source.emit('waitlist', [
      aWaitlistEntry(
        {
          status: 'notified',
          position: null,
          notifiedAt: NOW.toISOString(),
          notificationExpiresAt: '2027-01-15T10:30:00.000Z',
        },
        { name: 'Rock Night' },
      ),
    ]);

    expect(item('Rock Night')).toHaveTextContent('Tickets are available.');
    expect(waitlist.getMyWaitlist).toHaveBeenCalledTimes(1);
  });

  it('shows a better position when someone ahead leaves', async () => {
    const source = await liveWaitlist();

    source.emit('waitlist', [
      aWaitlistEntry({ status: 'waiting', position: 1 }, { name: 'Rock Night' }),
    ]);

    expect(item('Rock Night')).toHaveTextContent('#1');
  });

  it('falls back to what it loaded while the stream reconnects', async () => {
    const source = await liveWaitlist();
    source.emit('waitlist', [
      aWaitlistEntry({ status: 'waiting', position: 1 }, { name: 'Rock Night' }),
    ]);

    source.fail('retrying');

    expect(item('Rock Night')).toHaveTextContent('#2');
  });
});
