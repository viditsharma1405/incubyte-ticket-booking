import { motion, type Variants } from 'motion/react';
import { useId } from 'react';
import type { Booking } from '../../api/types';
import { Icon } from '../../components/ui/Icon';
import { formatEventDate } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { CATEGORY_STYLES } from '../events/categories';
import { CategoryGlyph } from '../events/CategoryGlyph';
import { venueLabel } from '../events/venue';
import { bookingReference } from './ticketCode';

const ticketsText = (n: number) => (n === 1 ? '1 ticket' : `${n} tickets`);

/**
 * Where a status stamp lands: in the empty space between the details and the total on wide
 * tickets; over the small print just above the total on phones (the ink lets it show through).
 */
const stampPlace =
  'stamp pointer-events-none absolute right-5 bottom-[5.25rem] flex rotate-[-9deg] items-center gap-1.5 ' +
  'rounded-lg border-[3px] px-3 py-0.5 font-display text-2xl font-black tracking-[0.2em] uppercase opacity-80 ' +
  'sm:top-[58%] sm:right-auto sm:bottom-auto sm:left-[60%] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:text-3xl';

const stubEntrance: Variants = {
  hidden: { opacity: 0, x: -24 },
  show: { opacity: 1, x: 0, transition: { type: 'spring', stiffness: 220, damping: 26 } },
};

/** One booking as a kept ticket stub: prices are the ones stored at booking time (BR-05). */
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
  // Partly cancelled (ADR-027): still confirmed, with some tickets given back.
  const partly = !cancelled && booking.cancelledTickets > 0;
  const start = new Date(event.startsAt);

  return (
    <motion.article
      aria-labelledby={titleId}
      variants={stubEntrance}
      className="drop-shadow-[0_18px_30px_rgb(0_0_0/0.5)]"
    >
      <div
        className={`ticket-cut paper relative flex flex-col overflow-hidden rounded-2xl text-ink sm:flex-row ${
          cancelled ? 'opacity-70 saturate-0' : ''
        }`}
        style={{ ['--cut' as string]: '6.5rem' }}
      >
        <div
          className={`flex shrink-0 items-center justify-between gap-3 px-5 py-3 sm:w-[6.5rem] sm:flex-col sm:justify-center sm:px-2 sm:py-5 ${style.stub}`}
        >
          <p className="font-mono text-[11px] font-medium tracking-[0.22em] uppercase">
            {start.toLocaleString(undefined, { month: 'short' })}
          </p>
          <p className="font-display text-5xl leading-none font-black">{start.getDate()}</p>
          <CategoryGlyph category={event.category} className="h-5 w-5 opacity-80" />
        </div>
        <div
          aria-hidden="true"
          className="hidden border-l-2 border-dashed border-ink/20 sm:my-4 sm:block"
        />

        <div className="min-w-0 flex-1 p-5">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] font-medium tracking-[0.16em] uppercase">
            {cancelled && (
              <span className="rounded-full bg-ink/10 px-2 py-0.5 text-ink-soft">Cancelled</span>
            )}
            {event.removed && (
              <span className="rounded-full bg-rose-700/10 px-2 py-0.5 text-rose-800">
                Event removed
              </span>
            )}
            <span className="ml-auto text-ink-soft">Ref. {bookingReference(booking.id)}</span>
          </div>
          <h2
            id={titleId}
            className="mt-2 font-display text-3xl leading-[0.95] font-extrabold tracking-tight uppercase"
          >
            {event.name}
          </h2>
          <p className="mt-2 text-sm text-ink-soft">
            {venueLabel(event)} · {formatEventDate(event.startsAt)}
          </p>
          <p className="mt-1 text-sm text-ink-soft">
            {partly
              ? `${booking.confirmedTickets} of ${ticketsText(booking.tickets)} confirmed · ${booking.cancelledTickets} cancelled`
              : ticketsText(booking.tickets)}{' '}
            · {formatMoney(booking.unitPrice)} per ticket · booked{' '}
            {formatEventDate(booking.bookedAt)}
          </p>
          {!cancelled && started && (
            <p className="mt-2 text-sm text-ink-soft italic">
              The event has started; it can no longer be cancelled.
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-4 border-t-2 border-dashed border-ink/15 px-5 py-4 sm:w-48 sm:flex-col sm:items-end sm:justify-center sm:border-t-0 sm:border-l-2">
          <div className="sm:text-right">
            <p className="font-mono text-[10px] tracking-[0.2em] text-ink-soft uppercase">
              {partly ? 'Confirmed' : 'Total'}
            </p>
            <p className="font-display text-3xl leading-none font-black">
              {formatMoney(partly ? booking.confirmedTotal : booking.totalPrice)}
            </p>
            {partly && (
              <p className="mt-1 text-xs text-ink-soft">
                of {formatMoney(booking.totalPrice)} booked
              </p>
            )}
          </div>
          {booking.cancellable && (
            <button
              type="button"
              onClick={() => onCancel(booking)}
              className="rounded-full px-3.5 py-1.5 text-sm font-semibold text-ink ring-1 ring-ink/25 transition ring-inset hover:bg-ink hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              Cancel booking
            </button>
          )}
        </div>

        {cancelled ? (
          <span aria-hidden="true" className={`${stampPlace} border-rose-700 text-rose-700`}>
            Void
          </span>
        ) : (
          // The stamp is the booking's status, so it stays readable to assistive technology.
          <span className={`${stampPlace} border-emerald-700 text-emerald-700`}>
            <Icon name="check" className="h-5 w-5 sm:h-6 sm:w-6" />
            Confirmed
          </span>
        )}
      </div>
    </motion.article>
  );
}
