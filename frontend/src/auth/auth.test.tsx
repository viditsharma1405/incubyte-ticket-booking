import { act, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from '../api/auth';
import * as bookingsApi from '../api/bookings';
import { ApiError } from '../api/client';
import * as client from '../api/client';
import * as events from '../api/events';
import { aSession, aUser, anAdmin } from '../test/fixtures';
import { signedIn, signedOut } from '../test/api-mocks';
import { renderApp } from '../test/render';

vi.mock('../api/auth');
vi.mock('../api/events');
vi.mock('../api/bookings');
vi.mock('../api/health');

beforeEach(() => {
  vi.mocked(events.listEvents).mockResolvedValue([]);
  vi.mocked(events.searchEvents).mockResolvedValue([]);
  vi.mocked(bookingsApi.getMyBookings).mockResolvedValue([]);
});

describe('login (FR-FE-02)', () => {
  it('sends a logged-out visitor to the login page', async () => {
    signedOut();

    renderApp('/');

    expect(await screen.findByRole('heading', { name: /log in/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
  });

  it('shows a loading state while the session is being checked', () => {
    vi.mocked(auth.getCurrentSession).mockReturnValue(new Promise(() => undefined));

    renderApp('/');

    expect(screen.getByRole('status', { name: /loading/i })).toBeInTheDocument();
  });

  it('logs in and returns to the page the visitor asked for', async () => {
    signedOut();
    vi.mocked(auth.login).mockResolvedValue(aSession());
    const { user } = renderApp('/bookings');

    await user.type(await screen.findByLabelText(/email/i), 'asha@example.com');
    await user.type(screen.getByLabelText(/password/i), 'correct horse');
    await user.click(screen.getByRole('button', { name: /log in/i }));

    expect(auth.login).toHaveBeenCalledWith({
      email: 'asha@example.com',
      password: 'correct horse',
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: /my bookings/i }),
    ).toBeInTheDocument();
  });

  it('requires email and password before calling the API', async () => {
    signedOut();
    const { user } = renderApp('/login');

    await user.click(await screen.findByRole('button', { name: /log in/i }));

    expect(screen.getByText('Enter your email.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('shows the server message for wrong credentials and keeps the email', async () => {
    signedOut();
    vi.mocked(auth.login).mockRejectedValue(
      new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.'),
    );
    const { user } = renderApp('/login');

    await user.type(await screen.findByLabelText(/email/i), 'asha@example.com');
    await user.type(screen.getByLabelText(/password/i), 'wrong');
    await user.click(screen.getByRole('button', { name: /log in/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
    expect(screen.getByLabelText(/email/i)).toHaveValue('asha@example.com');
  });

  it('disables the button while the request is in flight (EC-FE-08)', async () => {
    signedOut();
    vi.mocked(auth.login).mockReturnValue(new Promise(() => undefined));
    const { user } = renderApp('/login');

    await user.type(await screen.findByLabelText(/email/i), 'asha@example.com');
    await user.type(screen.getByLabelText(/password/i), 'secret');
    await user.click(screen.getByRole('button', { name: /log in/i }));

    expect(screen.getByRole('button', { name: /logging in/i })).toBeDisabled();
  });

  it('sends a logged-in user away from the login page', async () => {
    signedIn(aSession());

    renderApp('/login');

    expect(
      await screen.findByRole('heading', { level: 1, name: /upcoming events/i }),
    ).toBeInTheDocument();
  });
});

describe('demo admin login (ADR-030)', () => {
  it('offers one click to log in as the demo admin when the server allows it', async () => {
    signedOut();
    vi.mocked(auth.getDemoOptions).mockResolvedValue({ adminLogin: true });
    vi.mocked(auth.demoAdminLogin).mockResolvedValue(aSession(anAdmin()));
    const { user } = renderApp('/login');

    await user.click(await screen.findByRole('button', { name: 'Continue as demo admin' }));

    expect(auth.demoAdminLogin).toHaveBeenCalledTimes(1);
    expect(auth.login).not.toHaveBeenCalled();
    expect(await screen.findByRole('link', { name: /admin/i })).toBeInTheDocument();
  });

  it('explains that it is a shared demo account', async () => {
    signedOut();
    vi.mocked(auth.getDemoOptions).mockResolvedValue({ adminLogin: true });
    renderApp('/login');

    await screen.findByRole('button', { name: 'Continue as demo admin' });
    expect(screen.getByText(/shared demo account/i)).toBeInTheDocument();
  });

  it('shows no button when the server does not offer it', async () => {
    signedOut();
    vi.mocked(auth.getDemoOptions).mockResolvedValue({ adminLogin: false });
    renderApp('/login');

    await screen.findByRole('button', { name: /^log in$/i });
    await waitFor(() => expect(auth.getDemoOptions).toHaveBeenCalled());
    expect(
      screen.queryByRole('button', { name: 'Continue as demo admin' }),
    ).not.toBeInTheDocument();
  });

  it('shows no button when the check fails', async () => {
    signedOut();
    vi.mocked(auth.getDemoOptions).mockRejectedValue(new ApiError(500, 'INTERNAL', 'Down'));
    renderApp('/login');

    await screen.findByRole('button', { name: /^log in$/i });
    await waitFor(() => expect(auth.getDemoOptions).toHaveBeenCalled());
    expect(
      screen.queryByRole('button', { name: 'Continue as demo admin' }),
    ).not.toBeInTheDocument();
  });

  it('shows the server message if the demo login is refused', async () => {
    signedOut();
    vi.mocked(auth.getDemoOptions).mockResolvedValue({ adminLogin: true });
    vi.mocked(auth.demoAdminLogin).mockRejectedValue(
      new ApiError(503, 'DEMO_UNAVAILABLE', 'The demo admin login is not available.'),
    );
    const { user } = renderApp('/login');

    await user.click(await screen.findByRole('button', { name: 'Continue as demo admin' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The demo admin login is not available.',
    );
  });
});

describe('registration (FR-FE-01)', () => {
  it('registers, logs in with the same credentials and opens the events page', async () => {
    signedOut();
    vi.mocked(auth.register).mockResolvedValue({ user: aUser() });
    vi.mocked(auth.login).mockResolvedValue(aSession());
    const { user } = renderApp('/register');

    await user.type(await screen.findByLabelText(/name/i), 'Asha Rao');
    await user.type(screen.getByLabelText(/email/i), 'asha@example.com');
    await user.type(screen.getByLabelText(/^password/i), 'correct horse');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(auth.register).toHaveBeenCalledWith({
      name: 'Asha Rao',
      email: 'asha@example.com',
      password: 'correct horse',
    });
    expect(auth.login).toHaveBeenCalledWith({
      email: 'asha@example.com',
      password: 'correct horse',
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: /upcoming events/i }),
    ).toBeInTheDocument();
  });

  it('checks the fields before calling the API', async () => {
    signedOut();
    const { user } = renderApp('/register');

    await user.type(await screen.findByLabelText(/email/i), 'not-an-email');
    await user.type(screen.getByLabelText(/^password/i), 'short');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(screen.getByText('Enter your name.')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Use at least 8 characters.')).toBeInTheDocument();
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('shows server field errors next to the fields', async () => {
    signedOut();
    vi.mocked(auth.register).mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'The request is invalid.', [
        { field: 'password', message: 'must be at most 72 bytes' },
      ]),
    );
    const { user } = renderApp('/register');

    await user.type(await screen.findByLabelText(/name/i), 'Asha');
    await user.type(screen.getByLabelText(/email/i), 'asha@example.com');
    await user.type(screen.getByLabelText(/^password/i), 'long enough');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByText('Password must be at most 72 bytes')).toBeInTheDocument();
    expect(screen.getByLabelText(/^password/i)).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows a taken email clearly', async () => {
    signedOut();
    vi.mocked(auth.register).mockRejectedValue(
      new ApiError(409, 'EMAIL_TAKEN', 'An account with this email already exists.'),
    );
    const { user } = renderApp('/register');

    await user.type(await screen.findByLabelText(/name/i), 'Asha');
    await user.type(screen.getByLabelText(/email/i), 'asha@example.com');
    await user.type(screen.getByLabelText(/^password/i), 'long enough');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An account with this email already exists.',
    );
  });
});

describe('auth page pitch', () => {
  // The home page sells the product; these pages speak to the visitor at the door.
  const HOME_PITCH = /price you see|live seat counts|cancels until doors open/i;

  it('greets returning visitors on the login page, without repeating the home pitch', async () => {
    signedOut();

    renderApp('/login');

    expect(await screen.findByText(/back for/i)).toBeInTheDocument();
    // Just the headline and the ticket stack: no list of selling points.
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.getByTestId('stage-still')).toBeInTheDocument();
    expect(screen.queryByText(HOME_PITCH)).not.toBeInTheDocument();
  });

  it('welcomes first-timers on the register page with its own pitch', async () => {
    signedOut();

    renderApp('/register');

    expect(await screen.findByText(/first time\?/i)).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText(/back for/i)).not.toBeInTheDocument();
    expect(screen.queryByText(HOME_PITCH)).not.toBeInTheDocument();
  });
});

describe('navigation and logout', () => {
  it('shows a user the events and bookings links, but no admin link (FR-FE-14)', async () => {
    signedIn(aSession(aUser()));

    renderApp('/');

    const nav = await screen.findByRole('navigation', { name: /main/i });
    expect(within(nav).getByRole('link', { name: /events/i })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: /my bookings/i })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: /admin/i })).not.toBeInTheDocument();
    expect(screen.getByText('Asha Rao')).toBeInTheDocument();
  });

  it('shows admins the admin link but no My Bookings (admins cannot book)', async () => {
    signedIn(aSession(anAdmin()));

    renderApp('/');

    const nav = await screen.findByRole('navigation', { name: /main/i });
    expect(within(nav).getByRole('link', { name: /admin/i })).toHaveAttribute('href', '/admin');
    expect(within(nav).queryByRole('link', { name: /my bookings/i })).not.toBeInTheDocument();
  });

  it('sends an admin who opens My Bookings to the admin dashboard', async () => {
    signedIn(aSession(anAdmin()));

    renderApp('/bookings');

    expect(
      await screen.findByRole('heading', { level: 1, name: /manage events/i }),
    ).toBeInTheDocument();
  });

  it('logs out and returns to the login page', async () => {
    signedIn(aSession());
    vi.mocked(auth.logout).mockResolvedValue(undefined);
    const { user } = renderApp('/');

    await user.click(await screen.findByRole('button', { name: /log out/i }));

    expect(auth.logout).toHaveBeenCalled();
    expect(await screen.findByRole('heading', { name: /log in/i })).toBeInTheDocument();
  });

  it('logs the user out of the UI when the server reports an expired session (EC-FE-05)', async () => {
    signedIn(aSession());
    const listeners: (() => void)[] = [];
    vi.spyOn(client, 'onSessionExpired').mockImplementation((listener) => {
      listeners.push(listener);
      return () => undefined;
    });
    renderApp('/');
    await screen.findByRole('heading', { level: 1, name: /upcoming events/i });

    act(() => listeners.forEach((listener) => listener()));

    expect(await screen.findByRole('heading', { name: /log in/i })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/session has expired/i);
  });
});

describe('admin route protection (FR-FE-14, EC-FE-06)', () => {
  it('shows a normal user a not-authorised page instead of the admin area', async () => {
    signedIn(aSession(aUser()));

    renderApp('/admin');

    expect(
      await screen.findByRole('heading', { level: 1, name: /not authorised/i }),
    ).toBeInTheDocument();
    expect(events.listEvents).not.toHaveBeenCalled();
  });

  it('sends a logged-out visitor of an admin page to the login page', async () => {
    signedOut();

    renderApp('/admin/events/new');

    expect(await screen.findByRole('heading', { name: /log in/i })).toBeInTheDocument();
  });

  it('lets an admin in', async () => {
    signedIn(aSession(anAdmin()));

    renderApp('/admin');

    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: /manage events/i })).toBeInTheDocument(),
    );
  });
});
