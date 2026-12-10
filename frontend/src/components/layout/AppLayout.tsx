import { Link, Outlet } from 'react-router';
import { ApiStatus } from './ApiStatus';

export function AppLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <Link to="/" className="text-lg font-semibold tracking-tight text-indigo-700">
            Event Tickets
          </Link>
          {/* Navigation (events, my bookings, admin, login) is added with the feature pages. */}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <Outlet />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <p className="text-sm text-slate-500">Event Ticket Booking System</p>
          <ApiStatus />
        </div>
      </footer>
    </div>
  );
}
