import { motion, type Variants } from 'motion/react';
import { useId } from 'react';
import { Link } from 'react-router';
import type { TicketEvent } from '../../api/types';
import { Button } from '../../components/ui/Button';
import { CardWaitlistStatus } from '../waitlist/CardWaitlistStatus';
import { useCardWaitlist } from '../waitlist/useCardWaitlist';
import { Icon } from '../../components/ui/Icon';
import { formatEventDate } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { CATEGORY_STYLES } from './categories';
import { CategoryGlyph } from './CategoryGlyph';
import { bookingAvailability } from './eventRules';
import { seatsLabel } from './seats';
import { useTilt } from './useTilt';
import { useLiveSeats } from '../live/live-context';
import { withLiveSeats } from '../live/liveSeats';
import { SeatChange } from '../live/SeatChange';
import { venueLabel } from './venue';

const bookLabels = { open: 'Book', 'sold-out': 'Sold out', started: 'Booking closed' } as const;

/** Cards deal in one after another when the list appears (see EventsPage). */
const ticketEntrance: Variants = {
  hidden: { opacity: 0, y: 28, rotate: -1.2 },
  show: {
    opacity: 1,
    y: 0,
    rotate: 0,
    transition: { type: 'spring', stiffness: 260, damping: 26 },
  },
};

function SeatsTag({ seats }: { seats: number }) {
  if (seats === 0) return <span className="text-rose-700">{seatsLabel(seats)}</span>;
  if (seats <= 10) {
    return (
      <span className="flex items-center gap-1.5 text-amber-700">
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-amber-600 text-amber-600"
        />
        {seatsLabel(seats)}
      </span>
    );
  }
  return <span className="text-ink-soft">{seatsLabel(seats)}</span>;
}

/** An event as a paper ticket: a coloured stub with the date, a perforation, then the details. */
export function EventCard({
  event: loaded,
  now,
  onBook,
  onWaitlistSeatsAvailable,
}: {
  event: TicketEvent;
  now: Date;
  /** Omitted for admins, who cannot book: the card then shows no Book button. */
  onBook?: (event: TicketEvent) => void;
  /** A waitlist join found seats on sale again: reload so Book returns. */
  onWaitlistSeatsAvailable?: () => void;
}) {
  const titleId = useId();
  const { seatsFor } = useLiveSeats();
  const live = seatsFor(loaded.id);
  const event = withLiveSeats(loaded, seatsFor);
  const waitlist = useCardWaitlist(loaded.id, onWaitlistSeatsAvailable);
  const availability = bookingAvailability(event, now);
  const start = new Date(event.startsAt);
  const style = CATEGORY_STYLES[event.category];
  const free = Number(event.ticketPrice) === 0;
  const tilt = useTilt();

  return (
    <motion.article aria-labelledby={titleId} variants={ticketEntrance} className="group">
      <motion.div
        style={tilt.style}
        {...tilt.handlers}
        className="relative drop-shadow-[0_22px_34px_rgb(0_0_0/0.55)] transition-[filter] duration-300 will-change-transform group-hover:drop-shadow-[0_28px_44px_rgb(0_0_0/0.65)]"
      >
        <div
          className={`ticket-cut paper relative flex min-h-[15.5rem] overflow-hidden rounded-[1.1rem] text-ink ${
            availability === 'open' ? '' : 'saturate-[0.35]'
          }`}
        >
          <div
            className={`flex w-24 shrink-0 flex-col items-center justify-between px-2 py-5 text-ink ${style.stub}`}
          >
            <p className="font-mono text-[11px] font-medium tracking-[0.22em] uppercase">
              {start.toLocaleString(undefined, { month: 'short' })}
            </p>
            <p className="font-display text-[3.4rem] leading-none font-black">{start.getDate()}</p>
            <p className="text-center font-mono text-[10px] leading-relaxed tracking-[0.14em] uppercase">
              {start.toLocaleString(undefined, { weekday: 'short' })}
              <br />
              {start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
            </p>
            <CategoryGlyph category={event.category} className="h-6 w-6 opacity-80" />
          </div>

          <div aria-hidden="true" className="my-4 border-l-2 border-dashed border-ink/20" />

          <div className="flex min-w-0 flex-1 flex-col p-5 pl-4">
            <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] font-medium tracking-[0.16em] uppercase">
              <span className="text-ink-soft">{style.label}</span>
              <span className="flex flex-col items-end gap-1">
                <SeatsTag seats={event.seatsAvailable} />
                <SeatChange live={live} />
              </span>
            </div>
            <h3
              id={titleId}
              className="mt-2 font-display text-[2rem] leading-[0.92] font-extrabold tracking-tight text-balance uppercase [overflow-wrap:anywhere]"
            >
              {event.name}
            </h3>
            <p className="mt-3 flex items-start gap-1.5 text-sm text-ink-soft">
              <Icon name="pin" className="mt-0.5 h-4 w-4 shrink-0" />
              {venueLabel(event)}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-soft">
              <Icon name="clock" className="h-4 w-4 shrink-0" />
              {formatEventDate(event.startsAt)}
            </p>

            <div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-3 pt-5">
              <div>
                <p className="font-mono text-[10px] tracking-[0.2em] text-ink-soft uppercase">
                  Per ticket
                </p>
                <p className="font-display text-[2rem] leading-none font-extrabold">
                  {free ? 'Free' : formatMoney(event.ticketPrice)}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <Link
                  to={`/events/${event.id}`}
                  className="rounded-full px-3 py-2 text-sm font-semibold text-ink underline-offset-4 hover:underline focus-visible:outline-ink"
                >
                  Details
                </Link>
                {availability === 'sold-out'
                  ? // Joins at once, from the card (FR-FE-20). Both roles may join (AMB-36).
                    (waitlist.state.status === 'idle' ||
                      waitlist.state.status === 'joining' ||
                      waitlist.state.status === 'error') && (
                      <Button
                        variant="ink"
                        loading={waitlist.state.status === 'joining'}
                        loadingLabel="Joining…"
                        onClick={() => void waitlist.join()}
                        aria-label={`Join the waitlist for ${event.name}`}
                      >
                        Join waitlist
                      </Button>
                    )
                  : onBook && (
                      <Button
                        variant="ink"
                        disabled={availability !== 'open'}
                        onClick={() => onBook(event)}
                        aria-label={availability === 'open' ? `Book ${event.name}` : undefined}
                      >
                        {bookLabels[availability]}
                      </Button>
                    )}
              </div>
            </div>
            {availability === 'sold-out' && <CardWaitlistStatus state={waitlist.state} />}
          </div>

          {tilt.enabled && (
            <motion.div
              aria-hidden="true"
              style={{ background: tilt.sheen }}
              className="pointer-events-none absolute inset-0 opacity-0 mix-blend-soft-light transition-opacity duration-300 group-hover:opacity-100"
            />
          )}
        </div>
      </motion.div>
    </motion.article>
  );
}
