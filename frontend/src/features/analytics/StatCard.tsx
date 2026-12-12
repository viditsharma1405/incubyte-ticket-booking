import { useId, type ReactNode } from 'react';

/** One figure with its label; a labelled group so the label and value are read together. */
export function StatCard({
  label,
  value,
  note,
  emphasis = false,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  emphasis?: boolean;
}) {
  const id = useId();
  return (
    <div
      role="group"
      aria-labelledby={id}
      className={`rounded-2xl px-4 py-4 ring-1 backdrop-blur-xl ${
        emphasis ? 'bg-spot-400/[0.07] ring-spot-400/25' : 'bg-night-900/70 ring-white/10'
      }`}
    >
      <p id={id} className="text-xs font-semibold tracking-wide text-night-400 uppercase">
        {label}
      </p>
      <p className="mt-2 font-display text-3xl font-extrabold tracking-tight text-night-100 tabular-nums">
        {value}
      </p>
      {note && <p className="mt-1 text-xs text-night-400">{note}</p>}
    </div>
  );
}
