import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { listEvents } from '../../api/events';
import type { TicketEvent } from '../../api/types';
import { Alert } from '../../components/ui/Alert';
import { Button, ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/Spinner';
import { AddSeatsDialog } from '../../features/admin/AddSeatsDialog';
import { DeleteEventDialog } from '../../features/admin/DeleteEventDialog';
import { CategoryBadge } from '../../features/events/CategoryBadge';
import { formatEventDate } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { formatMoney } from '../../lib/money';
import { useAsyncData } from '../../lib/useAsyncData';
import { venueLabel } from '../../features/events/venue';

type Action = { kind: 'seats' | 'delete'; event: TicketEvent } | null;

export function AdminDashboardPage() {
  const location = useLocation();
  const { state, reload, setData } = useAsyncData(listEvents, []);
  const [action, setAction] = useState<Action>(null);
  const [notice, setNotice] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice ?? null,
  );

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Manage events"
        description="Create, edit and remove events, and add seats when demand grows."
        actions={<ButtonLink to="/admin/events/new">New event</ButtonLink>}
      />
      {notice && (
        <div className="mb-6">
          <Alert tone="success">{notice}</Alert>
        </div>
      )}
      {state.status === 'loading' && <LoadingState label="Loading events…" />}
      {state.status === 'error' && (
        <Alert
          action={
            <Button variant="secondary" size="sm" onClick={reload}>
              Try again
            </Button>
          }
        >
          {errorMessage(state.error)}
        </Alert>
      )}
      {state.status === 'success' && state.data.length === 0 && (
        <EmptyState
          title="No upcoming events"
          description="Create the first event to open bookings."
          action={<ButtonLink to="/admin/events/new">New event</ButtonLink>}
        />
      )}
      {state.status === 'success' && state.data.length > 0 && (
        <div className="relative overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold tracking-wide text-slate-500 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Event
                </th>
                <th scope="col" className="hidden px-4 py-3 lg:table-cell">
                  Starts
                </th>
                <th scope="col" className="hidden px-4 py-3 text-right sm:table-cell">
                  Price
                </th>
                <th scope="col" className="hidden px-4 py-3 text-right sm:table-cell">
                  Seats left
                </th>
                <th scope="col" className="px-3 py-3 text-right sm:px-4">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.data.map((event) => (
                <tr key={event.id} className="hover:bg-slate-50">
                  <td className="px-3 py-3 sm:px-4">
                    <p className="font-semibold text-slate-900">{event.name}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-slate-500">
                      <span className="font-mono text-xs">{event.code}</span>
                      <CategoryBadge category={event.category} />
                      <span>{venueLabel(event)}</span>
                    </p>
                    <p className="mt-1 text-slate-600 lg:hidden">
                      {formatEventDate(event.startsAt)}
                    </p>
                    <p className="mt-1 font-semibold text-slate-900 sm:hidden">
                      {formatMoney(event.ticketPrice)} · {event.seatsAvailable} seats left
                    </p>
                  </td>
                  <td className="hidden px-4 py-3 whitespace-nowrap text-slate-600 lg:table-cell">
                    {formatEventDate(event.startsAt)}
                  </td>
                  <td className="hidden px-4 py-3 text-right font-semibold sm:table-cell">
                    {formatMoney(event.ticketPrice)}
                  </td>
                  <td className="hidden px-4 py-3 text-right tabular-nums sm:table-cell">
                    {event.seatsAvailable}
                  </td>
                  <td className="px-3 py-3 sm:px-4">
                    <div className="flex flex-col items-end gap-1 whitespace-nowrap sm:flex-row sm:justify-end">
                      <Link
                        to={`/admin/events/${event.id}/edit`}
                        className="rounded-lg px-2.5 py-1.5 font-semibold text-brand-700 hover:bg-brand-50"
                      >
                        Edit
                      </Link>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setAction({ kind: 'seats', event })}
                      >
                        Add seats
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-rose-700! hover:bg-rose-50"
                        onClick={() => setAction({ kind: 'delete', event })}
                      >
                        Delete
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {action?.kind === 'seats' && (
        <AddSeatsDialog
          event={action.event}
          onClose={() => setAction(null)}
          onAdded={(updated) => {
            setData((list) => list.map((event) => (event.id === updated.id ? updated : event)));
            setAction(null);
            setNotice(`${updated.name} now has ${updated.seatsAvailable} seats available.`);
          }}
        />
      )}
      {action?.kind === 'delete' && (
        <DeleteEventDialog
          event={action.event}
          onClose={() => setAction(null)}
          onDeleted={(deleted) => {
            setData((list) => list.filter((event) => event.id !== deleted.id));
            setAction(null);
            setNotice(`${deleted.name} was deleted.`);
          }}
        />
      )}
    </>
  );
}
