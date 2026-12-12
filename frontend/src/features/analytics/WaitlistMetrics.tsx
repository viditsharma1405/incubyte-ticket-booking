import type { WaitlistAnalytics } from '../../api/analytics';
import { formatCount, formatPercent } from './format';
import { StatCard } from './StatCard';

/** Customer demand only; admin entries are counted apart because admins cannot book (AMB-36). */
export function WaitlistMetrics({ waitlist }: { waitlist: WaitlistAnalytics }) {
  const c = waitlist.customers;
  const admins = waitlist.admins.joined;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="Customers joined"
          value={formatCount(c.joined)}
          note="Entries joined in the range"
        />
        <StatCard
          label="Availability emails sent"
          value={formatCount(c.notificationsSent)}
          note="For customers notified in the range"
        />
        <StatCard label="Booked after the email" value={formatCount(c.bookedAfterNotification)} />
        <StatCard
          label="Windows expired"
          value={formatCount(c.windowsExpired)}
          note="Notified, but did not book in time"
        />
        <StatCard
          label="Waiting now"
          value={formatCount(c.currentlyWaiting)}
          note="Right now, any join date"
        />
        <StatCard
          label="Conversion"
          value={formatPercent(c.conversionRate)}
          note="Booked after the email ÷ emails sent"
          emphasis
        />
      </div>
      <p className="text-sm text-night-400">
        {formatCount(admins)} admin {admins === 1 ? 'entry' : 'entries'} joined in this range — not
        counted as customer demand, because admin accounts can’t book.
      </p>
    </div>
  );
}
