import type { AnalyticsOverview } from '../../api/analytics';
import { formatMoney } from '../../lib/money';
import { formatCount, formatPercent } from './format';
import { StatCard } from './StatCard';

const plural = (n: number, word: string) => `${formatCount(n)} ${word}${n === 1 ? '' : 's'}`;

/** Bookings made in the range (booked_at), and cancellations made in it (cancelled_at), apart. */
export function OverviewCards({ overview }: { overview: AnalyticsOverview }) {
  const made = overview.bookingsMade;
  const cancelled = overview.cancellationsMade;
  return (
    <section aria-labelledby="overview-heading" className="space-y-4">
      <h2 id="overview-heading" className="sr-only">
        Overview
      </h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="Bookings made"
          value={formatCount(made.bookings)}
          note="Booked in the range"
        />
        <StatCard
          label="Tickets booked"
          value={formatCount(made.tickets)}
          note="Across those bookings"
        />
        <StatCard label="Gross booking value" value={formatMoney(made.grossValue)} emphasis />
        <StatCard
          label="Net booking value"
          value={formatMoney(made.netValue)}
          note={`After ${formatMoney(made.cancelled.value)} of these bookings was cancelled`}
          emphasis
        />
        <StatCard
          label="Cancellation rate"
          value={formatPercent(made.cancellationRate)}
          note={`${plural(made.cancelled.bookings, 'booking')} of these cancelled since`}
        />
        <StatCard
          label="Currently confirmed tickets"
          value={formatCount(made.stillConfirmed.tickets)}
          note="Of the tickets booked in the range"
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,20rem)_1fr] sm:items-center">
        <StatCard
          label="Cancellations made"
          value={formatCount(cancelled.cancellations)}
          note={`${plural(cancelled.tickets, 'ticket')} · ${formatMoney(cancelled.value)}`}
        />
        <p className="text-sm text-night-400">
          Cancellations made in the range, whenever the booking was made. They are shown on their
          own and never subtracted from the bookings above, which already count their own later
          cancellations.
        </p>
      </div>
    </section>
  );
}
