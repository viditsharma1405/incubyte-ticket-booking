import type { ReactNode } from 'react';

type Tone = 'error' | 'success' | 'info' | 'warning';

const tones: Record<Tone, string> = {
  error: 'bg-rose-500/10 text-rose-200 ring-rose-400/30',
  success: 'bg-emerald-400/10 text-emerald-200 ring-emerald-400/30',
  info: 'bg-spot-400/10 text-spot-200 ring-spot-400/25',
  warning: 'bg-amber-400/10 text-amber-200 ring-amber-400/30',
};

/** Errors and warnings interrupt screen readers (role="alert"); others are polite. */
export function Alert({
  tone = 'error',
  title,
  children,
  action,
}: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const role = tone === 'error' || tone === 'warning' ? 'alert' : 'status';
  return (
    <div
      role={role}
      className={`rounded-xl px-4 py-3 text-sm ring-1 ring-inset backdrop-blur ${tones[tone]}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {title && <p className="font-semibold">{title}</p>}
          {children && <div className={title ? 'mt-1' : ''}>{children}</div>}
        </div>
        {action}
      </div>
    </div>
  );
}
