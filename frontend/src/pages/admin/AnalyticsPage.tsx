import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import {
  getAnalyticsOverview,
  getAnalyticsTrends,
  getEventPerformance,
  getWaitlistAnalytics,
  type AnalyticsFilters,
  type EventPerformance,
  type Granularity,
} from '../../api/analytics';
import { listVenues } from '../../api/venues';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { SelectField, TextField } from '../../components/ui/Field';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/Spinner';
import { EventPerformanceTable } from '../../features/analytics/EventPerformanceTable';
import { defaultRange, formatRangeLabel, rangeError } from '../../features/analytics/format';
import { OverviewCards } from '../../features/analytics/OverviewCards';
import { TrendChart } from '../../features/analytics/TrendChart';
import { WaitlistMetrics } from '../../features/analytics/WaitlistMetrics';
import { detailedErrorMessage } from '../../lib/errors';
import { useAsyncData } from '../../lib/useAsyncData';

const GRANULARITIES: { value: Granularity; label: string }[] = [
  { value: 'day', label: 'Daily' },
  { value: 'week', label: 'Weekly' },
  { value: 'month', label: 'Monthly' },
];
const isGranularity = (value: string | null): value is Granularity =>
  GRANULARITIES.some((g) => g.value === value);

/**
 * Loads the overview, events and waitlist blocks together, so they always show the same
 * filters. With an event filter, the unfiltered event list is fetched first for the picker.
 */
async function loadDashboard(filters: AnalyticsFilters) {
  const [eventOptions, overview, events, waitlist] = await Promise.all([
    filters.eventId ? getEventPerformance({ ...filters, eventId: undefined }) : null,
    getAnalyticsOverview(filters),
    getEventPerformance(filters),
    getWaitlistAnalytics(filters),
  ]);
  return {
    overview,
    events: events.events,
    eventOptions: (eventOptions ?? events).events,
    waitlist,
  };
}

function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <div>
        <h2 id={id} className="font-display text-2xl font-extrabold tracking-tight uppercase">
          {title}
        </h2>
        {description && <p className="mt-1 text-sm text-night-400">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** Admin analytics (FR-FE-22, ADR-026): booking value, never revenue; India dates. */
export function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const [fallback] = useState(() => defaultRange(new Date()));
  const filters: AnalyticsFilters = {
    from: params.get('from') ?? fallback.from,
    to: params.get('to') ?? fallback.to,
    eventId: params.get('eventId') ?? undefined,
    venueId: params.get('venueId') ?? undefined,
  };
  const granularityParam = params.get('granularity');
  const granularity: Granularity = isGranularity(granularityParam) ? granularityParam : 'day';
  const keys = [filters.from, filters.to, filters.eventId, filters.venueId];

  const dashboard = useAsyncData(() => loadDashboard(filters), keys);
  const trends = useAsyncData(
    () => getAnalyticsTrends(filters, granularity),
    [...keys, granularity],
  );
  const venues = useAsyncData(() => listVenues(), []);

  const [draft, setDraft] = useState({ from: filters.from, to: filters.to });
  const [draftError, setDraftError] = useState<string | null>(null);

  const update = (changes: Record<string, string | undefined>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set('from', filters.from);
        next.set('to', filters.to);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );

  function applyDates(event: FormEvent) {
    event.preventDefault();
    const error = rangeError(draft.from, draft.to);
    setDraftError(error);
    if (!error) update({ from: draft.from, to: draft.to });
  }

  const rangeLabel = formatRangeLabel(filters.from, filters.to);
  const data = dashboard.state.status === 'success' ? dashboard.state.data : null;
  const eventOptions: Pick<EventPerformance, 'id' | 'name' | 'removed'>[] =
    data?.eventOptions ?? [];
  const selectedMissing = filters.eventId && !eventOptions.some((e) => e.id === filters.eventId);
  const noActivity =
    data !== null &&
    data.overview.bookingsMade.bookings === 0 &&
    data.overview.cancellationsMade.cancellations === 0 &&
    data.events.length === 0 &&
    data.waitlist.customers.joined === 0 &&
    data.waitlist.customers.notificationsSent === 0 &&
    data.waitlist.customers.currentlyWaiting === 0 &&
    data.waitlist.admins.joined === 0;

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Analytics"
        description="How events are selling: bookings, cancellations, occupancy and waitlist demand."
      />

      <form
        onSubmit={applyDates}
        aria-label="Analytics filters"
        className="mb-4 grid gap-3 rounded-2xl bg-night-900/70 p-4 ring-1 ring-white/10 backdrop-blur-xl sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.4fr_1.4fr_auto] lg:items-end"
      >
        <TextField
          label="From"
          type="date"
          value={draft.from}
          onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
        />
        <TextField
          label="To"
          type="date"
          value={draft.to}
          onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
        />
        <SelectField
          label="Event"
          value={filters.eventId ?? ''}
          onChange={(e) => update({ eventId: e.target.value || undefined })}
        >
          <option value="">All events</option>
          {selectedMissing && (
            <option value={filters.eventId}>Selected event (no activity in range)</option>
          )}
          {eventOptions.map((e) => (
            <option key={e.id} value={e.id}>
              {e.removed ? `${e.name} (removed)` : e.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Venue"
          value={filters.venueId ?? ''}
          onChange={(e) => update({ venueId: e.target.value || undefined })}
        >
          <option value="">All venues</option>
          {venues.state.status === 'success' &&
            venues.state.data.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}, {v.city}
              </option>
            ))}
        </SelectField>
        <Button type="submit" variant="secondary">
          Apply dates
        </Button>
        {draftError && (
          <p role="alert" className="text-sm text-rose-300 sm:col-span-2 lg:col-span-5">
            {draftError}
          </p>
        )}
      </form>

      <div className="mb-10 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-sm">
        <p className="font-semibold text-night-200">
          {rangeLabel} · India time, both days included
        </p>
        <p className="text-night-400">
          Booking value is what tickets were booked for, not revenue — this app takes no payments.
        </p>
      </div>

      {dashboard.state.status === 'loading' && <LoadingState label="Loading analytics…" />}
      {dashboard.state.status === 'error' && (
        <Alert
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                dashboard.reload();
                trends.reload();
              }}
            >
              Try again
            </Button>
          }
        >
          {detailedErrorMessage(dashboard.state.error)}
        </Alert>
      )}
      {data && noActivity && (
        <EmptyState
          title="No activity in this range"
          description="No bookings, cancellations or waitlist entries match these filters. Try a wider date range or remove a filter."
        />
      )}
      {data && !noActivity && (
        <div className="space-y-12">
          <OverviewCards overview={data.overview} />

          <Section
            id="trends-heading"
            title="Bookings and cancellations over time"
            description="Two separate counts: bookings made on each date, and cancellations made on each date."
          >
            <fieldset className="flex flex-wrap gap-1">
              <legend className="sr-only">Granularity</legend>
              {GRANULARITIES.map((g) => (
                <label
                  key={g.value}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm font-semibold ring-1 ring-inset has-focus-visible:ring-2 has-focus-visible:ring-spot-400 ${
                    granularity === g.value
                      ? 'bg-spot-400/15 text-spot-200 ring-spot-400/40'
                      : 'text-night-300 ring-white/10 hover:text-night-100'
                  }`}
                >
                  <input
                    type="radio"
                    name="granularity"
                    value={g.value}
                    checked={granularity === g.value}
                    onChange={() =>
                      update({ granularity: g.value === 'day' ? undefined : g.value })
                    }
                    className="sr-only"
                  />
                  {g.label}
                </label>
              ))}
            </fieldset>
            <div className="rounded-2xl bg-night-900/70 p-4 ring-1 ring-white/10 backdrop-blur-xl">
              {trends.state.status === 'loading' && <LoadingState label="Loading trend…" />}
              {trends.state.status === 'error' && (
                <Alert
                  action={
                    <Button variant="secondary" size="sm" onClick={trends.reload}>
                      Try again
                    </Button>
                  }
                >
                  {detailedErrorMessage(trends.state.error)}
                </Alert>
              )}
              {trends.state.status === 'success' && (
                <TrendChart
                  buckets={trends.state.data.buckets}
                  granularity={trends.state.data.granularity}
                  rangeLabel={rangeLabel}
                />
              )}
            </div>
          </Section>

          <Section
            id="events-heading"
            title="Event performance"
            description="Bookings, tickets and value of bookings made in the range. Confirmed tickets, capacity (seats left + confirmed) and occupancy are as of now."
          >
            {data.events.length === 0 ? (
              <p className="rounded-2xl bg-night-900/70 px-4 py-6 text-center text-sm text-night-400 ring-1 ring-white/10">
                No event had bookings made in this range or starts in it.
              </p>
            ) : (
              <EventPerformanceTable events={data.events} now={new Date()} />
            )}
          </Section>

          <Section
            id="waitlist-heading"
            title="Waitlist demand"
            description="Customers only. An availability email is not a reservation."
          >
            <WaitlistMetrics waitlist={data.waitlist} />
          </Section>
        </div>
      )}
    </>
  );
}
