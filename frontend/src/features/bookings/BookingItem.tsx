import { useId } from 'react';
import type { Booking } from '../../api/types';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { formatEventDate } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { CATEGORY_STYLES } from '../events/categories';
import { venueLabel } from '../events/venue';

const ticketsText = (n: number) => (n === 1 ? '1 ticket' : `${n} tickets`);

/** One booking: prices are the ones stored at booking time (BR-05), never recalculated. */
export function BookingItem({
  booking,
  now,
  onCancel,
}: {
  booking: Booking;
  now: Date;
  onCancel: (booking: Booking) => void;
}) {
  const titleId = useId();
  const { event } = booking;
  const started = new Date(event.startsAt).getTime() <= now.getTime();
  const style = CATEGORY_STYLES[event.category];
  const cancelled = booking.status === 'cancelled';

  return (
    <article
      aria-labelledby={titleId}
      className={`flex flex-col gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:flex-row sm:items-center ${
        cancelled ? 'opacity-75' : ''
      }`}
    >
      <div
        aria-hidden="true"
        className={`grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-3xl ${style.banner}`}
      >
        {style.icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={titleId} className="text-lg font-bold text-slate-900">
            {event.name}
          </h2>
          {cancelled ? (
            <Badge tone="neutral">Cancelled</Badge>
          ) : (
            <Badge tone="success">Confirmed</Badge>
          )}
          {event.removed && <Badge tone="danger">Event removed</Badge>}
        </div>
        <p className="mt-1 text-sm text-slate-600">
          {venueLabel(event)} · {formatEventDate(event.startsAt)}
        </p>
        <p className="mt-1 text-sm text-slate-600">
          {ticketsText(booking.tickets)} · {formatMoney(booking.unitPrice)} per ticket · booked{' '}
          {formatEventDate(booking.bookedAt)}
        </p>
        {!cancelled && started && (
          <p className="mt-1 text-sm text-slate-500">
            The event has started; it can no longer be cancelled.
          </p>
        )}
      </div>
      <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end">
        <p className="text-xl font-bold text-slate-900">{formatMoney(booking.totalPrice)}</p>
        {booking.cancellable && (
          <Button variant="secondary" size="sm" onClick={() => onCancel(booking)}>
            Cancel booking
          </Button>
        )}
      </div>
    </article>
  );
}
