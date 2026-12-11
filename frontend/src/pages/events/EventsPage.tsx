import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { listEvents, searchEvents } from '../../api/events';
import type { EventFilters as ApiFilters, TicketEvent } from '../../api/types';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/Spinner';
import { BookingDialog } from '../../features/bookings/BookingDialog';
import { EventCard } from '../../features/events/EventCard';
import { EventFilters } from '../../features/events/EventFilters';
import { FILTER_FIELDS, type FilterValues } from '../../features/events/filters';
import { endOfDayIso, startOfDayIso } from '../../lib/dates';
import { detailedErrorMessage } from '../../lib/errors';
import { useAsyncData } from '../../lib/useAsyncData';
import { useCurrentUser } from '../../auth/auth-context';

function readFilters(params: URLSearchParams): FilterValues {
  const values = Object.fromEntries(FILTER_FIELDS.map((key) => [key, params.get(key) ?? '']));
  return values as unknown as FilterValues;
}

/** Form values -> search API filters: days become inclusive ISO ranges (AMB-10). */
function toApiFilters(values: FilterValues): ApiFilters {
  const filters: ApiFilters = {};
  for (const key of FILTER_FIELDS) {
    const value = values[key].trim();
    if (!value) continue;
    if (key === 'from') filters.from = startOfDayIso(value);
    else if (key === 'to') filters.to = endOfDayIso(value);
    else filters[key] = value;
  }
  return filters;
}

export function EventsPage() {
  const [params, setParams] = useSearchParams();
  const query = params.toString();
  const values = readFilters(params);
  const filtering = query !== '';
  const canBook = useCurrentUser().role !== 'admin';
  const [booking, setBooking] = useState<TicketEvent | null>(null);
  const { state, reload, setData } = useAsyncData(
    () => (filtering ? searchEvents(toApiFilters(values)) : listEvents()),
    [query],
  );

  function search(next: FilterValues) {
    const entries: [string, string][] = [];
    for (const key of FILTER_FIELDS) {
      const value = next[key].trim();
      if (value) entries.push([key, value]);
    }
    setParams(new URLSearchParams(entries));
  }

  return (
    <>
      <PageHeader
        eyebrow="Discover"
        title="Upcoming events"
        description="Find concerts, conferences, sports and theatre near you, and book your seats in seconds."
      />
      <EventFilters
        key={query}
        initial={values}
        onSearch={search}
        onClear={() => setParams(new URLSearchParams())}
      />

      <div className="mt-8">
        {state.status === 'loading' && <LoadingState label="Loading events…" />}
        {state.status === 'error' && (
          <Alert
            title="We couldn't load the events."
            action={
              <Button variant="secondary" size="sm" onClick={reload}>
                Try again
              </Button>
            }
          >
            {detailedErrorMessage(state.error)}
          </Alert>
        )}
        {state.status === 'success' && state.data.length === 0 && (
          <EmptyState
            title={filtering ? 'No events match your filters' : 'No upcoming events'}
            description={
              filtering
                ? 'Try a different name, a wider date range or fewer filters.'
                : 'New events are added regularly. Check back soon.'
            }
          />
        )}
        {state.status === 'success' && state.data.length > 0 && (
          <>
            <p className="mb-4 text-sm font-medium text-slate-600">
              {state.data.length === 1 ? '1 event' : `${state.data.length} events`}
            </p>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {state.data.map((event) => (
                <EventCard
                  key={event.id}
                  event={event}
                  now={new Date()}
                  onBook={canBook ? setBooking : undefined}
                />
              ))}
            </div>
          </>
        )}
      </div>
      {booking && (
        <BookingDialog
          event={booking}
          onClose={() => setBooking(null)}
          onBooked={(created) =>
            setData((list) =>
              list.map((e) =>
                e.id === created.event.id || e.id === booking.id
                  ? { ...e, seatsAvailable: e.seatsAvailable - created.tickets }
                  : e,
              ),
            )
          }
          onConflict={reload}
        />
      )}
    </>
  );
}
