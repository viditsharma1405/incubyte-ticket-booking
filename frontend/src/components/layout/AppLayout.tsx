import { NavLink, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../../auth/auth-context';
import { Button } from '../ui/Button';
import { ApiStatus } from './ApiStatus';

const navLink = ({ isActive }: { isActive: boolean }) =>
  `rounded-lg px-3 py-2 text-sm font-semibold transition ${
    isActive
      ? 'bg-brand-50 text-brand-700'
      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
  }`;

function Header() {
  const { state, logout } = useAuth();
  const navigate = useNavigate();
  const user = state.status === 'authenticated' ? state.user : null;

  async function handleLogout() {
    await logout();
    void navigate('/login', { replace: true });
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
        <NavLink to="/" className="flex items-center gap-2 text-lg font-bold tracking-tight">
          <span
            aria-hidden="true"
            className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-brand-600 to-accent-500 text-white"
          >
            🎟
          </span>
          <span className="text-slate-900">Event Tickets</span>
        </NavLink>

        {user && (
          <>
            <nav aria-label="Main" className="order-3 flex w-full gap-1 sm:order-none sm:w-auto">
              <NavLink to="/" end className={navLink}>
                Events
              </NavLink>
              {user.role !== 'admin' && (
                <NavLink to="/bookings" className={navLink}>
                  My Bookings
                </NavLink>
              )}
              {user.role === 'admin' && (
                <NavLink to="/admin" className={navLink}>
                  Admin
                </NavLink>
              )}
            </nav>
            <div className="ml-auto flex items-center gap-3">
              <div className="hidden text-right sm:block">
                <p className="text-sm font-semibold text-slate-900">{user.name}</p>
                <p className="text-xs text-slate-500">
                  {user.role === 'admin' ? 'Administrator' : user.email}
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => void handleLogout()}>
                Log out
              </Button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}

export function AppLayout() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <Outlet />
      </main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 sm:px-6">
          <p className="text-sm text-slate-500">Event Ticket Booking System</p>
          <ApiStatus />
        </div>
      </footer>
    </div>
  );
}
