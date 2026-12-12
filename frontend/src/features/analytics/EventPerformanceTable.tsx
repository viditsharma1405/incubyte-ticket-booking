import { useMemo, useState } from 'react';
import type { EventPerformance } from '../../api/analytics';
import { formatEventDate } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { formatCount, formatPercent } from './format';

type SortKey =
  'startsAt' | 'name' | 'bookings' | 'tickets' | 'grossValue' | 'confirmedTickets' | 'occupancy';
type Direction = 'ascending' | 'descending';

const sortValue: Record<SortKey, (e: EventPerformance) => number | string> = {
  startsAt: (e) => e.startsAt,
  name: (e) => e.name.toLowerCase(),
  bookings: (e) => e.bookings,
  tickets: (e) => e.tickets,
  // Display order only; the amounts themselves are never computed here.
  grossValue: (e) => Number(e.grossValue),
  confirmedTickets: (e) => e.confirmedTickets,
  occupancy: (e) => e.occupancy ?? -1,
};

function statusOf(event: EventPerformance, now: Date) {
  if (event.removed)
    return { label: 'Removed', tone: 'bg-rose-500/10 text-rose-200 ring-rose-400/30' };
  if (new Date(event.startsAt) <= now)
    return { label: 'Past', tone: 'bg-white/5 text-night-300 ring-white/15' };
  return { label: 'Upcoming', tone: 'bg-emerald-400/10 text-emerald-200 ring-emerald-400/30' };
}

function SortHeader({
  label,
  column,
  sort,
  onSort,
  className = '',
}: {
  label: string;
  column: SortKey;
  sort: { key: SortKey; direction: Direction } | null;
  onSort: (key: SortKey) => void;
  className?: string;
}) {
  const active = sort?.key === column;
  return (
    <th
      scope="col"
      aria-sort={active ? sort.direction : 'none'}
      className={`px-2 py-3 sm:px-3 ${className}`}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className="inline-flex items-center gap-1 rounded uppercase hover:text-night-100 focus-visible:ring-2 focus-visible:ring-spot-400 focus-visible:outline-none"
      >
        {label}
        <span aria-hidden="true" className={active ? 'text-spot-300' : 'text-night-600'}>
          {active && sort.direction === 'ascending' ? '▲' : '▼'}
        </span>
      </button>
    </th>
  );
}

/**
 * Per-event performance (FR-AN-04). Booking figures are the range's booking cohort; confirmed
 * tickets, capacity and occupancy are current. Server order (by start) until a column is chosen.
 */
export function EventPerformanceTable({ events, now }: { events: EventPerformance[]; now: Date }) {
  const [sort, setSort] = useState<{ key: SortKey; direction: Direction } | null>(null);
  const rows = useMemo(() => {
    if (!sort) return events;
    const value = sortValue[sort.key];
    const sign = sort.direction === 'ascending' ? 1 : -1;
    return [...events].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      return x < y ? -sign : x > y ? sign : 0;
    });
  }, [events, sort]);

  const onSort = (key: SortKey) =>
    setSort((current) =>
      current?.key === key
        ? { key, direction: current.direction === 'descending' ? 'ascending' : 'descending' }
        : { key, direction: key === 'name' || key === 'startsAt' ? 'ascending' : 'descending' },
    );
  const header = { sort, onSort };
  const num = 'text-right';

  return (
    <div className="relative overflow-x-auto rounded-2xl bg-night-900/70 ring-1 ring-white/10 backdrop-blur-xl">
      <table className="min-w-full divide-y divide-white/[0.08] text-sm">
        <caption className="sr-only">Event performance</caption>
        <thead className="bg-white/[0.03] text-left text-xs font-semibold tracking-wide text-night-400 uppercase">
          <tr>
            <SortHeader label="Event" column="name" {...header} />
            <th scope="col" className="hidden px-3 py-3 lg:table-cell">
              Venue
            </th>
            <SortHeader
              label="Date"
              column="startsAt"
              className="hidden lg:table-cell"
              {...header}
            />
            <SortHeader label="Bookings" column="bookings" className={num} {...header} />
            <SortHeader
              label="Tickets"
              column="tickets"
              className={`hidden sm:table-cell ${num}`}
              {...header}
            />
            <SortHeader label="Booking value" column="grossValue" className={num} {...header} />
            <SortHeader
              label="Confirmed"
              column="confirmedTickets"
              className={`hidden md:table-cell ${num}`}
              {...header}
            />
            <th scope="col" className={`hidden px-3 py-3 md:table-cell ${num}`}>
              Capacity
            </th>
            <SortHeader
              label="Occupancy"
              column="occupancy"
              className={`hidden sm:table-cell ${num}`}
              {...header}
            />
            <th scope="col" className="hidden px-3 py-3 sm:table-cell">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.05]">
          {rows.map((event) => {
            const status = statusOf(event, now);
            return (
              <tr key={event.id} className="hover:bg-white/[0.04]">
                <td className="min-w-36 px-2 py-3 sm:px-3">
                  <p className="font-semibold text-night-100">{event.name}</p>
                  <p className="font-mono text-xs text-night-500">
                    {event.code}
                    {/* Narrow screens hide the status column, so the status rides here. */}
                    <span className="sm:hidden"> · {status.label.toLowerCase()}</span>
                  </p>
                  <p className="text-xs text-night-400 lg:hidden">
                    {event.venue} · {event.city}
                  </p>
                </td>
                <td className="hidden min-w-40 px-3 py-3 text-night-300 lg:table-cell">
                  {event.venue}, {event.city}
                </td>
                <td className="hidden px-3 py-3 whitespace-nowrap text-night-300 lg:table-cell">
                  {formatEventDate(event.startsAt)}
                </td>
                <td className={`px-2 py-3 tabular-nums sm:px-3 ${num}`}>
                  {formatCount(event.bookings)}
                  {event.cancelledBookings > 0 && (
                    <span className="block text-xs text-night-500">
                      {formatCount(event.cancelledBookings)} cancelled
                    </span>
                  )}
                </td>
                <td className={`hidden px-3 py-3 tabular-nums sm:table-cell ${num}`}>
                  {formatCount(event.tickets)}
                </td>
                <td
                  className={`px-2 py-3 font-semibold whitespace-nowrap tabular-nums sm:px-3 ${num}`}
                >
                  {formatMoney(event.grossValue)}
                </td>
                <td className={`hidden px-3 py-3 tabular-nums md:table-cell ${num}`}>
                  {formatCount(event.confirmedTickets)}
                </td>
                <td className={`hidden px-3 py-3 tabular-nums md:table-cell ${num}`}>
                  {formatCount(event.capacity)}
                </td>
                <td className={`hidden px-3 py-3 tabular-nums sm:table-cell ${num}`}>
                  {formatPercent(event.occupancy)}
                </td>
                <td className="hidden px-3 py-3 sm:table-cell">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${status.tone}`}
                  >
                    {status.label}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
