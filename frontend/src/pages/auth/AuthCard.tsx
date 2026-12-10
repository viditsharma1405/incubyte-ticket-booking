import type { ReactNode } from 'react';

/** Two-column layout for login and registration: brand panel + form card. */
export function AuthCard({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="mx-auto grid max-w-5xl overflow-hidden rounded-3xl bg-white shadow-xl ring-1 ring-slate-200 lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-brand-700 via-brand-600 to-accent-500 p-10 text-white lg:block">
        <div className="absolute -top-16 -right-16 h-64 w-64 rounded-full bg-white/10" />
        <div className="absolute -bottom-24 -left-10 h-72 w-72 rounded-full bg-white/10" />
        <div className="relative">
          <p className="text-sm font-semibold tracking-widest uppercase opacity-80">
            Event Tickets
          </p>
          <p className="mt-6 text-3xl leading-tight font-bold">
            Concerts, conferences, sports and theatre. Your next seat is a click away.
          </p>
          <ul className="mt-8 space-y-3 text-white/90">
            <li>✓ Live seat availability</li>
            <li>✓ Prices locked in when you book</li>
            <li>✓ Cancel any time before the event starts</li>
          </ul>
        </div>
      </div>
      <div className="p-6 sm:p-10">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        <p className="mt-2 text-slate-600">{subtitle}</p>
        <div className="mt-8">{children}</div>
        <div className="mt-8 border-t border-slate-100 pt-6 text-sm text-slate-600">{footer}</div>
      </div>
    </div>
  );
}
