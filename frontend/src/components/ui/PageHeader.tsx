import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-10 flex flex-wrap items-end justify-between gap-6">
      <div>
        {eyebrow && (
          <p className="font-mono text-xs tracking-[0.3em] text-spot-400 uppercase">{eyebrow}</p>
        )}
        <h1 className="mt-2 font-display text-5xl leading-[0.9] font-extrabold tracking-tight uppercase sm:text-6xl">
          {title}
        </h1>
        {description && <p className="mt-4 max-w-2xl text-night-300">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
    </div>
  );
}
