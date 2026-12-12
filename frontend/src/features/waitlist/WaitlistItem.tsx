import { useId } from 'react';
import { Link } from 'react-router';
import type { WaitlistEntry } from '../../api/types';
import { Button } from '../../components/ui/Button';
import { formatEventDate } from '../../lib/dates';
import { CATEGORY_STYLES } from '../events/categories';
import { venueLabel } from '../events/venue';

const ACTIVE = new Set(['waiting', 'notified']);

function minutesLeft(expiresAt: string, now: Date) {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now.getTime()) / 60_000));
}

function StatusText({ entry, now }: { entry: WaitlistEntry; now: Date }) {
  switch (entry.status) {
    case 'waiting':
      return entry.notificationEligible ? (
        <p>
          Waiting
          {entry.position !== null && (
            <>
              {' '}
              · <strong>#{entry.position} in line</strong>
            </>
          )}
          . We'll email you if tickets come back and it's your turn.
        </p>
      ) : (
        <p>Waiting · you won't be notified.</p>
      );
    case 'notified': {
      const left = entry.notificationExpiresAt ? minutesLeft(entry.notificationExpiresAt, now) : 0;
      return (
        <div>
          <p className="font-semibold text-emerald-300">Tickets are available.</p>
          <p className="mt-1">
            You're first in line for {left} more {left === 1 ? 'minute' : 'minutes'}. Tickets are
            not held for you: anyone can still book them.
          </p>
          <Link
            to={`/events/${entry.event.id}`}
            className="mt-2 inline-block font-semibold text-spot-300 underline underline-offset-4"
          >
            Book now
          </Link>
        </div>
      );
    }
    case 'booked':
      return <p>Booked. Find your tickets in My Bookings.</p>;
    case 'expired':
      return <p>Your turn ended. Rejoin if the event sells out again.</p>;
    case 'left':
      return <p>You left this waitlist.</p>;
    case 'closed':
      return <p>Closed: the event was removed or has started.</p>;
  }
}

/** One waitlist entry with its status; Leave on active entries (FR-FE-21). */
export function WaitlistItem({
  entry,
  now,
  leaving,
  onLeave,
}: {
  entry: WaitlistEntry;
  now: Date;
  leaving: boolean;
  onLeave: (entry: WaitlistEntry) => void;
}) {
  const titleId = useId();
  const { event } = entry;
  const style = CATEGORY_STYLES[event.category];
  const active = ACTIVE.has(entry.status);

  return (
    <article
      aria-labelledby={titleId}
      className={`rounded-2xl bg-night-900/80 p-5 ring-1 ring-white/[0.08] ${active ? '' : 'opacity-75'}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className={`font-mono text-[11px] tracking-[0.2em] uppercase ${style.text}`}>
            {event.code}
            {event.removed && (
              <span className="ml-3 rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-200">
                Event removed
              </span>
            )}
          </p>
          <h2
            id={titleId}
            className="mt-1 font-display text-2xl font-black tracking-wide uppercase [overflow-wrap:anywhere]"
          >
            {event.name}
          </h2>
          <p className="mt-1 text-sm text-night-300">
            {venueLabel(event)} · {formatEventDate(event.startsAt)}
          </p>
        </div>
        {active && (
          <Button
            variant="ghost"
            size="sm"
            loading={leaving}
            loadingLabel="Leaving…"
            onClick={() => onLeave(entry)}
          >
            Leave waitlist
          </Button>
        )}
      </div>
      <div className="mt-4 text-sm text-night-200">
        <StatusText entry={entry} now={now} />
      </div>
    </article>
  );
}
