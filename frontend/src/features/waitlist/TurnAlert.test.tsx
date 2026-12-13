import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as bookings from '../../api/bookings';
import { signedIn } from '../../test/api-mocks';
import { FakeEventSource } from '../../test/fakeEventSource';
import { NOW, aSession, aWaitlistEntry, anAdmin } from '../../test/fixtures';
import { renderApp } from '../../test/render';

vi.mock('../../api/auth');
vi.mock('../../api/events');
vi.mock('../../api/bookings');
vi.mock('../../api/health');
vi.mock('../../api/waitlist');

/* "It's your turn" on any page (FR-FE-24, ADR-028, AMB-48, EC-LW-06/07). */
const notified = (overrides = {}) =>
  aWaitlistEntry(
    {
      id: 'w-1',
      status: 'notified',
      position: null,
      notifiedAt: NOW.toISOString(),
      notificationExpiresAt: '2027-01-15T10:30:00.000Z',
      ...overrides,
    },
    { id: 'e-1', name: 'Rock Night' },
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  sessionStorage.clear();
  signedIn(aSession());
  vi.mocked(bookings.getMyBookings).mockResolvedValue([]);
  FakeEventSource.reset();
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function onBookingsPage() {
  const view = renderApp('/bookings');
  await screen.findByRole('heading', { name: 'My Bookings' });
  const source = await waitFor(() => FakeEventSource.latest());
  source.open();
  return { ...view, source };
}
const turnAlert = () => screen.queryByRole('alert', { name: "It's your turn" });

describe('the "your turn" alert', () => {
  it('appears on any page when an entry becomes notified, with a Book link', async () => {
    const { source } = await onBookingsPage();
    expect(turnAlert()).not.toBeInTheDocument();

    source.emit('waitlist', [notified()]);

    const alert = turnAlert()!;
    expect(alert).toHaveTextContent('Tickets are available for Rock Night');
    expect(alert).toHaveTextContent('first in line for 30 more minutes');
    expect(alert).toHaveTextContent('Not held');
    expect(within(alert).getByRole('link', { name: 'Book now' })).toHaveAttribute(
      'href',
      '/events/e-1',
    );
  });

  it('can be dismissed, and stays dismissed for this window (AMB-48)', async () => {
    const { source, user } = await onBookingsPage();
    source.emit('waitlist', [notified()]);

    await user.click(within(turnAlert()!).getByRole('button', { name: 'Dismiss' }));
    expect(turnAlert()).not.toBeInTheDocument();

    source.emit('waitlist', [notified()]);
    expect(turnAlert()).not.toBeInTheDocument();
  });

  it('comes back for a later window of the same entry', async () => {
    const { source, user } = await onBookingsPage();
    source.emit('waitlist', [notified()]);
    await user.click(within(turnAlert()!).getByRole('button', { name: 'Dismiss' }));

    source.emit('waitlist', [notified({ notifiedAt: '2027-01-15T11:00:00.000Z' })]);

    expect(turnAlert()).toBeInTheDocument();
  });

  it('goes away by itself once the entry is no longer notified', async () => {
    const { source } = await onBookingsPage();
    source.emit('waitlist', [notified()]);

    source.emit('waitlist', [notified({ status: 'booked' })]);

    expect(turnAlert()).not.toBeInTheDocument();
  });

  it('is never shown for waiting entries, or to admins (EC-LW-07)', async () => {
    signedIn(aSession(anAdmin()));
    const view = renderApp('/admin');
    await screen.findByRole('heading', { level: 1 });
    const source = await waitFor(() => FakeEventSource.latest());
    source.open();

    source.emit('waitlist', [
      notified({ notificationEligible: false }),
      aWaitlistEntry({ status: 'waiting', position: 1 }),
    ]);

    expect(turnAlert()).not.toBeInTheDocument();
    view.unmount();
  });
});
