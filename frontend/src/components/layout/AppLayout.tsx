import { motion } from 'motion/react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { LiveSeatsProvider } from '../../features/live/LiveSeatsProvider';
import { TurnAlert } from '../../features/waitlist/TurnAlert';
import { useAuth } from '../../auth/auth-context';
import { Button } from '../ui/Button';
import { ApiStatus } from './ApiStatus';

/** The wordmark: a ticket stub glyph in the spotlight colour beside condensed lettering. */
function Wordmark() {
  return (
    <NavLink to="/" className="group flex items-center gap-2.5">
      <svg
        viewBox="0 0 40 28"
        aria-hidden="true"
        className="h-7 w-10 -rotate-6 text-spot-400 transition duration-300 group-hover:rotate-0"
      >
        <path
          fill="currentColor"
          d="M3 2h34a1 1 0 0 1 1 1v6.5a4.5 4.5 0 0 0 0 9V25a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-6.5a4.5 4.5 0 0 0 0-9V3a1 1 0 0 1 1-1z"
        />
        <path
          d="M27 5v18"
          stroke="var(--color-night-950)"
          strokeWidth="1.6"
          strokeDasharray="2 2.4"
        />
        <path d="M9 10.5h12M9 14h9M9 17.5h11" stroke="var(--color-night-950)" strokeWidth="1.6" />
      </svg>
      <span className="font-display text-2xl leading-none font-extrabold tracking-wide uppercase">
        Event Tickets
      </span>
    </NavLink>
  );
}

function NavItem({ to, end, children }: { to: string; end?: boolean; children: string }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `relative px-3 py-2 text-sm font-semibold transition ${
          isActive ? 'text-night-100' : 'text-night-400 hover:text-night-100'
        }`
      }
    >
      {({ isActive }) => (
        <>
          {children}
          {isActive && (
            <motion.span
              layoutId="nav-underline"
              aria-hidden="true"
              className="absolute inset-x-3 -bottom-[13px] h-[3px] rounded-full bg-spot-400 shadow-[0_0_16px_var(--color-spot-400)]"
              transition={{ type: 'spring', stiffness: 500, damping: 38 }}
            />
          )}
        </>
      )}
    </NavLink>
  );
}

function Header() {
  const { state, logout } = useAuth();
  const navigate = useNavigate();
  const user = state.status === 'authenticated' ? state.user : null;

  async function handleLogout() {
    await logout();
    void navigate('/login', { replace: true });
  }

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-night-950/70 backdrop-blur-xl">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3 sm:px-6">
        <Wordmark />

        {user && (
          <>
            <nav aria-label="Main" className="order-3 flex w-full gap-1 sm:order-none sm:w-auto">
              <NavItem to="/" end>
                Events
              </NavItem>
              {user.role !== 'admin' && <NavItem to="/bookings">My Bookings</NavItem>}
              {user.role !== 'admin' && <NavItem to="/waitlist">My Waitlist</NavItem>}
              {user.role === 'admin' && <NavItem to="/admin">Admin</NavItem>}
              {user.role === 'admin' && <NavItem to="/analytics">Analytics</NavItem>}
            </nav>
            <div className="ml-auto flex items-center gap-3">
              <div className="hidden text-right sm:block">
                <p className="text-sm font-semibold">{user.name}</p>
                <p className="text-xs text-night-400">
                  {user.role === 'admin' ? 'Administrator' : user.email}
                </p>
              </div>
              <span
                aria-hidden="true"
                className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-spot-300 to-spot-600 font-display text-lg font-extrabold text-ink"
              >
                {user.name.trim().charAt(0).toUpperCase()}
              </span>
              <Button variant="ghost" size="sm" onClick={() => void handleLogout()}>
                Log out
              </Button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}

/** Two soft spotlights at the top of the page, behind everything; purely decorative. */
function Stagelights() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[56rem] overflow-hidden"
    >
      <div className="absolute -top-40 -left-32 h-[34rem] w-[34rem] rounded-full bg-spot-500/[0.09] blur-[110px]" />
      <div className="absolute -top-56 right-[-10rem] h-[38rem] w-[38rem] rounded-full bg-concert/[0.08] blur-[120px]" />
    </div>
  );
}

export function AppLayout() {
  const { pathname } = useLocation();
  const { state } = useAuth();
  return (
    <LiveSeatsProvider enabled={state.status === 'authenticated'}>
      <div className="grain relative isolate flex min-h-screen flex-col">
        <Stagelights />
        <Header />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
          <TurnAlert />
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          >
            <Outlet />
          </motion.div>
        </main>
        <footer className="border-t border-white/[0.07]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 sm:px-6">
            <p className="font-mono text-xs tracking-[0.2em] text-night-500 uppercase">
              Event Tickets · Seen it live &gt; seen it on stories
            </p>
            <ApiStatus />
          </div>
        </footer>
      </div>
    </LiveSeatsProvider>
  );
}
