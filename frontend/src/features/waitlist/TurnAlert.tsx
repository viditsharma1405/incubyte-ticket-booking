import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { WaitlistEntry } from '../../api/types';
import { useLiveWaitlist } from '../live/live-context';

const DISMISSED = 'waitlist-turn-dismissed:';
/** One window of one entry: a later notification of the same entry is a new turn (AMB-48). */
const turnKey = (entry: WaitlistEntry) => `${DISMISSED}${entry.id}:${entry.notifiedAt ?? ''}`;

function isDismissed(entry: WaitlistEntry): boolean {
  try {
    return sessionStorage.getItem(turnKey(entry)) === '1';
  } catch {
    return false;
  }
}

function minutesLeft(entry: WaitlistEntry, now: Date): number {
  if (!entry.notificationExpiresAt) return 0;
  return Math.max(
    0,
    Math.ceil((new Date(entry.notificationExpiresAt).getTime() - now.getTime()) / 60_000),
  );
}

/**
 * "It's your turn" on every page (FR-FE-24, ADR-028): one alert per notified entry the live
 * stream reports, for customers only (admins are never notified, so never eligible). It adds to
 * the email, holds no ticket and leaves by itself once the entry is no longer notified.
 */
export function TurnAlert() {
  const entries = useLiveWaitlist();
  const [, setDismissals] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const turns = (entries ?? []).filter(
    (entry) => entry.status === 'notified' && entry.notificationEligible && !isDismissed(entry),
  );

  // Keeps the minutes left current while a turn is shown.
  useEffect(() => {
    if (turns.length === 0) return;
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, [turns.length]);

  function dismiss(entry: WaitlistEntry) {
    try {
      sessionStorage.setItem(turnKey(entry), '1');
    } catch {
      // Storage unavailable: it still hides for this render.
    }
    setDismissals((n) => n + 1);
  }

  if (turns.length === 0) return null;
  return (
    <div className="mb-8 space-y-3">
      {turns.map((entry) => {
        const left = minutesLeft(entry, now);
        return (
          <div
            key={turnKey(entry)}
            role="alert"
            aria-label="It's your turn"
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-emerald-400/10 px-5 py-4 text-sm text-emerald-50 ring-1 ring-emerald-300/40 ring-inset"
          >
            <div>
              <p className="font-semibold text-emerald-200">
                It's your turn. Tickets are available for {entry.event.name}.
              </p>
              <p className="mt-1 text-emerald-100/80">
                You're first in line for {left} more {left === 1 ? 'minute' : 'minutes'}. Not held:
                tickets are still on open sale, so book soon.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link
                to={`/events/${entry.event.id}`}
                className="rounded-full bg-emerald-300 px-4 py-2 font-semibold text-night-950 transition hover:bg-emerald-200"
              >
                Book now
              </Link>
              <button
                type="button"
                onClick={() => dismiss(entry)}
                className="rounded-full px-3 py-2 font-semibold text-emerald-100 ring-1 ring-emerald-200/30 ring-inset transition hover:bg-emerald-200/10"
              >
                Dismiss
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
