import type { ReactNode } from 'react';
import { Icon } from './Icon';

/** An empty stage: a torn ticket outline, a headline and an optional way forward. */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-dashed border-white/15 bg-night-900/50 px-6 py-16 text-center">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-24 mx-auto h-48 w-80 rounded-full bg-spot-400/10 blur-3xl"
      />
      <Icon name="ticket" className="relative mx-auto h-10 w-10 -rotate-12 text-night-500" />
      <h2 className="relative mt-5 font-display text-3xl font-extrabold tracking-tight uppercase">
        {title}
      </h2>
      {description && (
        <p className="relative mx-auto mt-2 max-w-md text-night-300">{description}</p>
      )}
      {action && <div className="relative mt-7 flex justify-center">{action}</div>}
    </div>
  );
}
