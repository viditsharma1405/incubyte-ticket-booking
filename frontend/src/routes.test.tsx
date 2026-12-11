import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as auth from './api/auth';
import { ApiError } from './api/client';
import * as events from './api/events';
import { getHealth } from './api/health';
import { aSession } from './test/fixtures';
import { FakeEventSource } from './test/fakeEventSource';
import { renderApp } from './test/render';

vi.mock('./api/auth');
vi.mock('./api/events');
vi.mock('./api/health');

/** Every page needs a session (AMB-01), so the shell is checked signed in. */
function signedInShell() {
  vi.mocked(auth.getCurrentSession).mockResolvedValue(aSession());
  vi.mocked(events.listEvents).mockResolvedValue([]);
}

describe('application shell', () => {
  it('shows the app name and the events page at "/"', async () => {
    signedInShell();
    vi.mocked(getHealth).mockResolvedValue({ status: 'ok' });

    renderApp('/');

    expect(screen.getByRole('banner')).toHaveTextContent('Event Tickets');
    expect(
      await screen.findByRole('heading', { level: 1, name: /upcoming events/i }),
    ).toBeInTheDocument();
    // The hero states the product's promises: price lock and cancel-until-doors-open.
    expect(screen.getByText(/the price you see is the price you pay/i)).toBeInTheDocument();
    expect(screen.getByText(/cancel right up until doors open/i)).toBeInTheDocument();
    expect(await screen.findByText('API online')).toBeInTheDocument();
  });

  it('shows a not-found page with a link home for unknown URLs', async () => {
    signedInShell();
    vi.mocked(getHealth).mockResolvedValue({ status: 'ok' });

    renderApp('/no-such-page');

    expect(
      await screen.findByRole('heading', { level: 1, name: /page not found/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to events/i })).toHaveAttribute('href', '/');
  });

  it('reports when the API is unavailable', async () => {
    signedInShell();
    vi.mocked(getHealth).mockRejectedValue(
      new ApiError(503, 'SERVICE_UNAVAILABLE', 'The database is unavailable.'),
    );

    renderApp('/');

    expect(await screen.findByText('API unavailable')).toBeInTheDocument();
  });
});

describe('live seat stream (ADR-022)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is not opened before the user signs in', async () => {
    FakeEventSource.reset();
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.mocked(auth.getCurrentSession).mockRejectedValue(
      new ApiError(401, 'UNAUTHENTICATED', 'You need to log in to do that.'),
    );
    vi.mocked(getHealth).mockResolvedValue({ status: 'ok' });

    renderApp('/login');
    await screen.findByRole('heading', { name: /log in/i });

    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it('opens one stream for the signed-in app', async () => {
    FakeEventSource.reset();
    vi.stubGlobal('EventSource', FakeEventSource);
    signedInShell();
    vi.mocked(getHealth).mockResolvedValue({ status: 'ok' });

    renderApp('/');
    await screen.findByRole('heading', { level: 1, name: /upcoming events/i });

    // The stream opens in an effect after sign-in; wait for it, but never accept a second one.
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});
