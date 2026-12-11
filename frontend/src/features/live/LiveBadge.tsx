import { useLiveSeats } from './live-context';

/** Says whether the seat counts on screen are live right now. */
export function LiveBadge({ className = '' }: { className?: string }) {
  const { status } = useLiveSeats();
  if (status === 'live') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-2.5 py-1 font-mono text-[10.5px] tracking-[0.2em] text-emerald-300 uppercase ring-1 ring-emerald-400/30 ${className}`}
        title="Seat counts update as people book"
      >
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-emerald-400 text-emerald-400"
        />
        Live
      </span>
    );
  }
  if (status === 'reconnecting') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full bg-white/5 px-2.5 py-1 font-mono text-[10.5px] tracking-[0.2em] text-night-300 uppercase ring-1 ring-white/10 ${className}`}
      >
        Reconnecting…
      </span>
    );
  }
  return null;
}
