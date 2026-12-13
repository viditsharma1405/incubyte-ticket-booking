import { Navigate, Outlet, useLocation } from 'react-router';
import { LoadingState } from '../components/ui/Spinner';
import { ForbiddenPage } from '../pages/ForbiddenPage';
import { useAuth } from './auth-context';

/** Pages that need a session (all of them except login and register, AMB-01). */
export function RequireAuth() {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') return <LoadingState label="Loading…" />;
  if (state.status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return <Outlet />;
}

/** Admin pages. Hiding them is for usability; the API enforces the role (FR-FE-14). */
export function RequireAdmin() {
  const { state } = useAuth();
  if (state.status === 'authenticated' && state.user.role !== 'admin') return <ForbiddenPage />;
  return <Outlet />;
}

/** Customer-only pages (My Bookings, My Waitlist): admin accounts cannot book (AMB-18, revised). */
export function RequireCustomer() {
  const { state } = useAuth();
  if (state.status === 'authenticated' && state.user.role === 'admin') {
    return <Navigate to="/admin" replace />;
  }
  return <Outlet />;
}

/**
 * Login and register. Once a session exists (already logged in, or just logged in / registered)
 * this sends the user to the page they originally asked for, or to the events page.
 */
export function GuestOnly() {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') return <LoadingState label="Loading…" />;
  if (state.status === 'authenticated') {
    const from = (location.state as { from?: string } | null)?.from ?? '/';
    return <Navigate to={from} replace />;
  }
  return <Outlet />;
}
