import { useId } from 'react';
import { Link } from 'react-router';
import type { TicketEvent } from '../../api/types';
import { Button } from '../../components/ui/Button';
import { formatEventDate } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { CATEGORY_STYLES } from './categories';
import { CategoryBadge } from './CategoryBadge';
import { bookingAvailability } from './eventRules';
import { seatsLabel } from './seats';
import { venueLabel } from './venue';

const bookLabels = { open: 'Book', 'sold-out': 'Sold out', started: 'Booking closed' } as const;

export function EventCard({
  event,
  now,
  onBook,
}: {
  event: TicketEvent;
  now: Date;
  /** Omitted for admins, who cannot book: the card then shows no Book button. */
  onBook?: (event: TicketEvent) => void;
}) {
  const titleId = useId();
  const availability = bookingAvailability(event, now);
  const start = new Date(event.startsAt);
  const style = CATEGORY_STYLES[event.category];
  const free = Number(event.ticketPrice) === 0;

  return (
    <article
      aria-labelledby={titleId}
      className="group flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-lg"
    >
      <div className={`relative h-28 bg-gradient-to-br ${style.banner}`}>
        <span aria-hidden="true" className="absolute right-4 bottom-2 text-5xl opacity-90">
          {style.icon}
        </span>
        <div className="absolute top-3 left-3 rounded-xl bg-white/95 px-3 py-1.5 text-center shadow-sm">
          <p className="text-xs font-bold text-accent-600 uppercase">
            {start.toLocaleString(undefined, { month: 'short' })}
          </p>
          <p className="text-xl leading-none font-bold text-slate-900">{start.getDate()}</p>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center justify-between gap-2">
          <CategoryBadge category={event.category} />
          <span
            className={`text-xs font-semibold ${
              event.seatsAvailable === 0
                ? 'text-rose-600'
                : event.seatsAvailable <= 10
                  ? 'text-amber-700'
                  : 'text-emerald-700'
            }`}
          >
            {seatsLabel(event.seatsAvailable)}
          </span>
        </div>
        <h3 id={titleId} className="mt-3 text-lg leading-snug font-bold text-slate-900">
          {event.name}
        </h3>
        <p className="mt-1 text-sm text-slate-600">📍 {venueLabel(event)}</p>
        <p className="mt-1 text-sm text-slate-600">🗓 {formatEventDate(event.startsAt)}</p>

        <div className="mt-auto flex items-end justify-between gap-3 pt-5">
          <div>
            <p className="text-xs text-slate-500">Per ticket</p>
            <p className="text-xl font-bold text-slate-900">
              {free ? 'Free' : formatMoney(event.ticketPrice)}
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              to={`/events/${event.id}`}
              className="rounded-xl px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"
            >
              Details
            </Link>
            {onBook && (
              <Button
                size="md"
                disabled={availability !== 'open'}
                onClick={() => onBook(event)}
                aria-label={availability === 'open' ? `Book ${event.name}` : undefined}
              >
                {bookLabels[availability]}
              </Button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
