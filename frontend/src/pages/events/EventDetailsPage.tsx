import { motion } from 'motion/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useCurrentUser } from '../../auth/auth-context';
import { ApiError } from '../../api/client';
import { getEvent } from '../../api/events';
import { Alert } from '../../components/ui/Alert';
import { Button, ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/Spinner';
import { BookingDialog } from '../../features/bookings/BookingDialog';
import { CATEGORY_STYLES } from '../../features/events/categories';
import { CategoryBadge } from '../../features/events/CategoryBadge';
import { CategoryGlyph } from '../../features/events/CategoryGlyph';
import { startsIn } from '../../features/events/countdown';
import { bookingAvailability } from '../../features/events/eventRules';
import { seatsLabel } from '../../features/events/seats';
import { venueLabel } from '../../features/events/venue';
import { useLiveSeats } from '../../features/live/live-context';
import { WaitlistJoin } from '../../features/waitlist/WaitlistJoin';
import { LiveBadge } from '../../features/live/LiveBadge';
import { withLiveSeats } from '../../features/live/liveSeats';
import { SeatChange } from '../../features/live/SeatChange';
import { formatEventDate } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { formatMoney } from '../../lib/money';
import { useAsyncData } from '../../lib/useAsyncData';

const REMOVED_TEXT =
  "This event has just been removed by the organiser, so it can't be booked. Existing bookings stay valid.";

const closedText = {
  'sold-out': 'Every seat has been snapped up. Organisers sometimes add more, so check back.',
  started: "Too late for this one: it's already started, so booking is closed.",
} as const;
const buttonText = { open: 'Book tickets', 'sold-out': 'Sold out', started: 'Booking closed' };

const rise = (delay: number) => ({
  initial: { opacity: 0, y: 24 },
  animate: { opacity: 1, y: 0 },
  transition: { type: 'spring' as const, stiffness: 160, damping: 22, delay },
});

export function EventDetailsPage() {
  const { id = '' } = useParams();
  const { state, reload, setData } = useAsyncData(() => getEvent(id), [id]);
  const canBook = useCurrentUser().role !== 'admin';
  const [booking, setBooking] = useState(false);
  /** Set when a join found seats on sale again; shown after the reload (SEATS_AVAILABLE). */
  const [waitlistNotice, setWaitlistNotice] = useState<string | null>(null);
  const { seatsFor } = useLiveSeats();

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

  const event = withLiveSeats(state.data, seatsFor);
  const removed = seatsFor(event.id)?.removed === true;
  const now = new Date();
  const availability = bookingAvailability(event, now);
  const style = CATEGORY_STYLES[event.category];
  const start = new Date(event.startsAt);
  // Sold out and not started: the only time a waitlist exists (BR-21). Customers only.
  const waitlist = canBook && availability === 'sold-out' && (
    <WaitlistJoin
      key={event.id}
      eventId={event.id}
      onSeatsAvailable={(message) => {
        setWaitlistNotice(message);
        reload();
      }}
    />
  );

  return (
    <article>
      <Link
        to="/"
        className="inline-flex items-center gap-2 font-mono text-xs tracking-[0.2em] text-night-400 uppercase transition hover:text-night-100"
      >
        <Icon name="back" className="h-4 w-4" />
        All events
      </Link>

      <div className="relative mt-6 grid gap-10 lg:grid-cols-[1fr_22rem] lg:items-start">
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -top-24 -left-24 -z-10 h-[20rem] w-[20rem] rounded-full sm:h-[30rem] sm:w-[30rem] bg-radial ${style.glow} to-transparent blur-2xl`}
        />
        <div>
          <motion.div {...rise(0)}>
            <CategoryBadge category={event.category} />
          </motion.div>
          <motion.h1
            {...rise(0.06)}
            className="mt-4 font-display text-[clamp(3.5rem,9vw,7rem)] leading-[0.85] font-black tracking-tight text-balance uppercase [overflow-wrap:anywhere]"
          >
            {event.name}
          </motion.h1>
          <motion.p
            {...rise(0.12)}
            className={`mt-5 inline-flex items-center gap-2 rounded-full bg-white/[0.05] px-4 py-1.5 font-mono text-xs tracking-[0.15em] uppercase ring-1 ring-white/10 ${style.text}`}
          >
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
            {startsIn(event.startsAt, now)}
          </motion.p>
          <LiveBadge className="ml-3 align-middle" />

          <motion.dl
            {...rise(0.18)}
            className="mt-10 grid gap-px overflow-hidden rounded-2xl bg-white/[0.07] ring-1 ring-white/[0.07] sm:grid-cols-3"
          >
            {[
              { term: 'When', value: formatEventDate(event.startsAt), icon: 'clock' as const },
              { term: 'Where', value: venueLabel(event), icon: 'pin' as const },
              { term: 'Event code', value: event.code, icon: 'ticket' as const, mono: true },
            ].map((item) => (
              <div key={item.term} className="bg-night-900/90 p-5">
                <dt className="flex items-center gap-2 font-mono text-[10.5px] tracking-[0.22em] text-night-400 uppercase">
                  <Icon name={item.icon} className="h-3.5 w-3.5" />
                  {item.term}
                </dt>
                <dd className={`mt-2 font-semibold ${item.mono ? 'font-mono' : ''}`}>
                  {item.value}
                </dd>
              </div>
            ))}
          </motion.dl>
        </div>

        <motion.aside
          initial={{ opacity: 0, y: 40, rotate: 3 }}
          animate={{ opacity: 1, y: 0, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 120, damping: 16, delay: 0.2 }}
          className="lg:sticky lg:top-28"
        >
          <div className="ticket-cut-y paper overflow-hidden rounded-[1.4rem] text-ink drop-shadow-[0_30px_50px_rgb(0_0_0/0.6)]">
            <div className={`flex items-center justify-between px-6 py-4 ${style.stub}`}>
              <p className="font-display text-2xl font-black tracking-wide uppercase">
                {start.toLocaleString(undefined, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                })}
              </p>
              <CategoryGlyph category={event.category} className="h-7 w-7" />
            </div>
            <div className="p-6">
              <p className="font-mono text-[10.5px] tracking-[0.22em] text-ink-soft uppercase">
                Per ticket
              </p>
              <p className="font-display text-6xl leading-none font-black">
                {formatMoney(event.ticketPrice)}
              </p>
              <p className="mt-3 flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-soft">
                {seatsLabel(event.seatsAvailable)}
                <SeatChange live={seatsFor(event.id)} />
              </p>
            </div>
            <div aria-hidden="true" className="mx-6 border-t-2 border-dashed border-ink/20" />
            <div className="p-6">
              {removed ? (
                <p className="text-sm text-ink-soft">{REMOVED_TEXT}</p>
              ) : canBook ? (
                <>
                  {availability !== 'open' && (
                    <p className="mb-4 text-sm text-ink-soft">{closedText[availability]}</p>
                  )}
                  {availability === 'open' && waitlistNotice && (
                    <p className="mb-4 text-sm text-ink-soft">{waitlistNotice}</p>
                  )}
                  <Button
                    variant="ink"
                    size="lg"
                    className="w-full"
                    disabled={availability !== 'open'}
                    onClick={() => setBooking(true)}
                  >
                    {buttonText[availability]}
                    {availability === 'open' && <Icon name="arrow" className="h-4 w-4" />}
                  </Button>
                  {waitlist}
                </>
              ) : (
                <>
                  <p className="mb-4 text-sm text-ink-soft">
                    Admin accounts can't book tickets: you run the show. Customers book from their
                    own accounts.
                  </p>
                  <ButtonLink
                    to={`/admin/events/${event.id}/edit`}
                    variant="ink"
                    size="lg"
                    className="w-full"
                  >
                    Edit event
                  </ButtonLink>
                  {waitlist}
                </>
              )}
            </div>
          </div>
        </motion.aside>
      </div>

      {booking && !removed && (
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
