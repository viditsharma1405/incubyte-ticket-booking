import { motion } from 'motion/react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { listEvents, searchEvents } from '../../api/events';
import type { EventFilters as ApiFilters, TicketEvent } from '../../api/types';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { BookingDialog } from '../../features/bookings/BookingDialog';
import { EventCard } from '../../features/events/EventCard';
import { StageHero } from '../../features/stage/StageHero';
import { EventFilters } from '../../features/events/EventFilters';
import { useLiveSeats } from '../../features/live/live-context';
import { LiveBadge } from '../../features/live/LiveBadge';
import { FILTER_FIELDS, type FilterValues } from '../../features/events/filters';
import { endOfDayIso, startOfDayIso } from '../../lib/dates';
import { detailedErrorMessage } from '../../lib/errors';
import { useAsyncData } from '../../lib/useAsyncData';
import { useCurrentUser } from '../../auth/auth-context';

/** A theatre marquee of what's coming up; decorative (the list below says the same). */
function Marquee({ events }: { events: TicketEvent[] }) {
  const items = events.slice(0, 12).map((event) => {
    const day = new Date(event.startsAt).toLocaleString(undefined, {
      day: 'numeric',
      month: 'short',
    });
    return `${event.name} · ${event.city} · ${day}`;
  });
  const row = (copy: number) =>
    items.map((text, i) => (
      <span key={`${copy}-${i}`} className="flex items-center gap-6 pr-6">
        {text}
        <span className="text-spot-400">✦</span>
      </span>
    ));
  return (
    <div
      aria-hidden="true"
      className="relative -mx-4 my-12 overflow-hidden border-y border-white/[0.07] bg-night-900/40 py-3 sm:-mx-6 [mask-image:linear-gradient(90deg,transparent,#000_10%,#000_90%,transparent)]"
    >
      <div className="flex w-max animate-marquee font-display text-xl font-bold tracking-wide whitespace-nowrap text-night-300 uppercase">
        {row(0)}
        {row(1)}
      </div>
    </div>
  );
}

function TicketSkeletons() {
  return (
    <div
      role="status"
      aria-label="Loading events…"
      className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3"
    >
      {[0, 1, 2].map((i) => (
        <div key={i} className="ticket-cut skeleton flex h-[15.5rem] rounded-[1.1rem]">
          <div className="w-24 shrink-0 bg-white/[0.04]" />
        </div>
      ))}
    </div>
  );
}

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
  const { seatsFor } = useLiveSeats();
  // Events removed while the page is open leave the list (ADR-022).
  const listed =
    state.status === 'success' ? state.data.filter((event) => !seatsFor(event.id)?.removed) : [];

  function search(next: FilterValues) {
    const entries: [string, string][] = [];
    for (const key of FILTER_FIELDS) {
      const value = next[key].trim();
      if (value) entries.push([key, value]);
    }
    setParams(new URLSearchParams(entries));
  }

  const upcoming = state.status === 'success' && !filtering ? state.data : [];

  return (
    <>
      <section className="grid items-center gap-6 lg:grid-cols-[1.05fr_1fr]">
        <div>
          {/* The page's name stays the h1; the punch line below is the display text. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <motion.h1
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
              className="flex items-center gap-3 font-mono text-xs tracking-[0.3em] text-spot-400 uppercase"
            >
              <span aria-hidden="true" className="h-px w-10 bg-spot-400" />
              Upcoming events
            </motion.h1>
            <LiveBadge />
          </div>
          <p className="mt-5 font-display text-[clamp(3.2rem,7vw,5.6rem)] leading-[0.85] font-black tracking-tight uppercase">
            <motion.span
              className="block"
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 140, damping: 18, delay: 0.15 }}
            >
              Less scrolling.
            </motion.span>{' '}
            <motion.span
              className="text-outline block"
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 140, damping: 18, delay: 0.28 }}
            >
              More going.
            </motion.span>
          </p>
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5 }}
            className="mt-6 max-w-md text-lg text-night-300"
          >
            Live seats. The price you see is the price you pay. Cancel right up until doors open.
          </motion.p>
        </div>
        <StageHero />
      </section>

      {upcoming.length > 0 ? <Marquee events={upcoming} /> : <div className="h-12" />}

      <EventFilters
        key={query}
        initial={values}
        onSearch={search}
        onClear={() => setParams(new URLSearchParams())}
      />

      <div className="mt-10">
        {state.status === 'loading' && <TicketSkeletons />}
        {state.status === 'error' && (
          <Alert
            title="The lineup didn't load."
            action={
              <Button variant="secondary" size="sm" onClick={reload}>
                Try again
              </Button>
            }
          >
            {detailedErrorMessage(state.error)}
          </Alert>
        )}
        {state.status === 'success' && listed.length === 0 && (
          <EmptyState
            title={filtering ? 'Nothing matches that. Yet.' : 'The stage is empty. For now.'}
            description={
              filtering
                ? 'Try another name, a wider date range or fewer filters. Your next plan might be one tweak away.'
                : 'New events drop all the time. Check back soon: the next big night is loading.'
            }
          />
        )}
        {state.status === 'success' && listed.length > 0 && (
          <>
            <p className="mb-6 font-mono text-xs tracking-[0.25em] text-night-400 uppercase">
              {listed.length === 1 ? '1 event' : `${listed.length} events`}
            </p>
            <motion.div
              key={query}
              initial="hidden"
              animate="show"
              variants={{ show: { transition: { staggerChildren: 0.07 } } }}
              className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3"
            >
              {listed.map((event) => (
                <EventCard
                  key={event.id}
                  event={event}
                  now={new Date()}
                  onBook={canBook ? setBooking : undefined}
                  onWaitlistSeatsAvailable={reload}
                />
              ))}
            </motion.div>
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
