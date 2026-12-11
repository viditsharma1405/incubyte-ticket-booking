import { useState } from 'react';
import { useParams } from 'react-router';
import { useCurrentUser } from '../../auth/auth-context';
import { ApiError } from '../../api/client';
import { getEvent } from '../../api/events';
import { Alert } from '../../components/ui/Alert';
import { Button, ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { LoadingState } from '../../components/ui/Spinner';
import { BookingDialog } from '../../features/bookings/BookingDialog';
import { CATEGORY_STYLES } from '../../features/events/categories';
import { CategoryBadge } from '../../features/events/CategoryBadge';
import { bookingAvailability } from '../../features/events/eventRules';
import { seatsLabel } from '../../features/events/seats';
import { formatEventDate } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { formatMoney } from '../../lib/money';
import { useAsyncData } from '../../lib/useAsyncData';
import { venueLabel } from '../../features/events/venue';

const closedText = {
  'sold-out': 'All seats for this event have been booked.',
  started: 'This event has already started, so booking is closed.',
} as const;
const buttonText = { open: 'Book tickets', 'sold-out': 'Sold out', started: 'Booking closed' };

export function EventDetailsPage() {
  const { id = '' } = useParams();
  const { state, reload, setData } = useAsyncData(() => getEvent(id), [id]);
  const canBook = useCurrentUser().role !== 'admin';
  const [booking, setBooking] = useState(false);

  if (state.status === 'loading') return <LoadingState label="Loading event…" />;
  if (state.status === 'error') {
    if (state.error instanceof ApiError && state.error.status === 404) {
      return (
        <EmptyState
          title="Event not found"
          description="This event doesn't exist or has been removed."
          action={<ButtonLink to="/">Back to events</ButtonLink>}
        />
      );
    }
    return (
      <Alert action={<Button onClick={reload}>Try again</Button>}>
        {errorMessage(state.error)}
      </Alert>
    );
  }

  const event = state.data;
  const availability = bookingAvailability(event, new Date());
  const style = CATEGORY_STYLES[event.category];

  return (
    <article className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200">
      <div className={`relative h-40 bg-gradient-to-br sm:h-56 ${style.banner}`}>
        <span aria-hidden="true" className="absolute right-6 bottom-4 text-7xl">
          {style.icon}
        </span>
      </div>
      <div className="grid gap-8 p-6 sm:p-10 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <CategoryBadge category={event.category} />
          <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">{event.name}</h1>
          <dl className="mt-6 grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-slate-500">When</dt>
              <dd className="font-semibold">{formatEventDate(event.startsAt)}</dd>
            </div>
            <div>
              <dt className="text-sm text-slate-500">Where</dt>
              <dd className="font-semibold">{venueLabel(event)}</dd>
            </div>
            <div>
              <dt className="text-sm text-slate-500">Event code</dt>
              <dd className="font-mono">{event.code}</dd>
            </div>
          </dl>
        </div>
        <aside className="rounded-2xl bg-slate-50 p-6 ring-1 ring-slate-200">
          <p className="text-sm text-slate-500">Per ticket</p>
          <p className="text-3xl font-bold">{formatMoney(event.ticketPrice)}</p>
          <p className="mt-2 text-sm font-semibold text-slate-700">
            {seatsLabel(event.seatsAvailable)}
          </p>
          {canBook ? (
            <>
              {availability !== 'open' && (
                <p className="mt-3 text-sm text-slate-600">{closedText[availability]}</p>
              )}
              <Button
                size="lg"
                className="mt-6 w-full"
                disabled={availability !== 'open'}
                onClick={() => setBooking(true)}
              >
                {buttonText[availability]}
              </Button>
            </>
          ) : (
            <>
              <p className="mt-3 text-sm text-slate-600">
                Admin accounts can't book tickets. Customers book from their own accounts.
              </p>
              <ButtonLink to={`/admin/events/${event.id}/edit`} size="lg" className="mt-6 w-full">
                Edit event
              </ButtonLink>
            </>
          )}
        </aside>
      </div>
      {booking && (
        <BookingDialog
          event={event}
          onClose={() => setBooking(false)}
          onBooked={(b) => setData((e) => ({ ...e, seatsAvailable: e.seatsAvailable - b.tickets }))}
          onConflict={reload}
        />
      )}
    </article>
  );
}
