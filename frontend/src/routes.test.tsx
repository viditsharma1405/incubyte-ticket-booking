import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './api/client';
import { getHealth } from './api/health';
import { routes } from './routes';

vi.mock('./api/health', () => ({ getHealth: vi.fn() }));

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}

describe('application shell', () => {
  it('shows the app name and the home page at "/"', async () => {
    vi.mocked(getHealth).mockResolvedValue({ status: 'ok' });

    renderAt('/');

    expect(screen.getByRole('banner')).toHaveTextContent('Event Tickets');
    expect(screen.getByRole('heading', { level: 1, name: /upcoming events/i })).toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent('API online');
  });

  it('shows a not-found page with a link home for unknown URLs', async () => {
    vi.mocked(getHealth).mockResolvedValue({ status: 'ok' });

    renderAt('/no-such-page');

    expect(screen.getByRole('heading', { level: 1, name: /page not found/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to events/i })).toHaveAttribute('href', '/');
    expect(await screen.findByRole('status')).toHaveTextContent('API online');
  });

  it('reports when the API is unavailable', async () => {
    vi.mocked(getHealth).mockRejectedValue(
      new ApiError(503, 'SERVICE_UNAVAILABLE', 'The database is unavailable.'),
    );

    renderAt('/');

    expect(await screen.findByRole('status')).toHaveTextContent('API unavailable');
  });
});
