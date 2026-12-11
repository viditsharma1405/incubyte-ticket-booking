import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { LiveSeat } from './liveSeats';

/** How long a change stays on screen. */
const SHOW_MS = 4_000;

/**
 * A short-lived "2 just booked" / "3 just opened up" note. Decorative: the seat count itself
 * changes in place, so assistive technology does not hear a stream of announcements.
 */
export function SeatChange({ live }: { live: LiveSeat | undefined }) {
  if (!live || live.change === 0) return null;
  // Keyed by the change, so each new change starts its own note.
  return <ChangeNote key={live.changedAt} change={live.change} changedAt={live.changedAt} />;
}

function ChangeNote({ change, changedAt }: { change: number; changedAt: number }) {
  // A change seen again later (e.g. after navigating back) is old news: start hidden.
  const [visible, setVisible] = useState(() => Date.now() - changedAt < SHOW_MS);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), SHOW_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return null;
  const amount = Math.abs(change);
  const booked = change < 0;
  return (
    <motion.span
      aria-hidden="true"
      initial={{ opacity: 0, y: 6, scale: 0.9 }}
      animate={{ opacity: [0, 1, 1, 0], y: [6, 0, 0, -4], scale: [0.9, 1, 1, 1] }}
      transition={{ duration: SHOW_MS / 1000, times: [0, 0.08, 0.85, 1] }}
      className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[10px] font-medium tracking-[0.12em] uppercase ${
        booked ? 'bg-rose-600/10 text-rose-700' : 'bg-emerald-600/10 text-emerald-700'
      }`}
    >
      {booked ? `${amount} just booked` : `${amount} just opened up`}
    </motion.span>
  );
}
