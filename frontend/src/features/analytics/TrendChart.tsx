import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Granularity, TrendBucket } from '../../api/analytics';
import { formatMoney } from '../../lib/money';
import { ticks } from './axis';
import { formatCount, formatDay, formatRangeLabel } from './format';

/*
 * Two series on one count axis (bookings made, cancellations made), never netted (BR-28).
 * Colours validated for the dark surface (dataviz validator: CVD dE 28.4, contrast >= 3:1).
 */
const SERIES = [
  { key: 'bookingsMade', label: 'Bookings made', color: '#d28e05' },
  { key: 'cancellationsMade', label: 'Cancellations made', color: '#338ced' },
] as const;

const HEIGHT = 240;
const MARGIN = { top: 16, right: 16, bottom: 28, left: 40 };
const SURFACE = '#0c0f18';

const countOf = (bucket: TrendBucket, key: (typeof SERIES)[number]['key']) =>
  key === 'bookingsMade' ? bucket.bookingsMade.bookings : bucket.cancellationsMade.cancellations;

function useWidth(fallback = 640) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(280, Math.round(entry.contentRect.width)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

const bucketLabel = (b: TrendBucket) => formatRangeLabel(b.start, b.end);
const shortDay = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );

export function TrendChart({
  buckets,
  granularity,
  rangeLabel,
}: {
  buckets: TrendBucket[];
  granularity: Granularity;
  rangeLabel: string;
}) {
  const { ref, width } = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  const plotW = width - MARGIN.left - MARGIN.right;
  const plotH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const max = Math.max(0, ...buckets.flatMap((b) => SERIES.map((s) => countOf(b, s.key))));
  const yTicks = ticks(max);
  const yTop = yTicks[yTicks.length - 1]!;
  const x = (i: number) =>
    MARGIN.left + (buckets.length === 1 ? plotW / 2 : (i * plotW) / (buckets.length - 1));
  const y = (v: number) => MARGIN.top + plotH - (v / yTop) * plotH;
  const labelEvery = Math.max(1, Math.ceil(buckets.length / Math.max(2, Math.floor(plotW / 70))));
  const showMarkers = buckets.length <= 31;

  const nearest = (clientX: number, rect: DOMRect) => {
    const px = ((clientX - rect.left) / rect.width) * width;
    if (buckets.length === 1) return 0;
    const i = Math.round(((px - MARGIN.left) / plotW) * (buckets.length - 1));
    return Math.min(buckets.length - 1, Math.max(0, i));
  };
  const onPointer = (event: PointerEvent<SVGRectElement>) =>
    setActive(
      nearest(
        event.clientX,
        (event.currentTarget.ownerSVGElement ?? event.currentTarget).getBoundingClientRect(),
      ),
    );
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 1 : -1;
      setActive((i) =>
        Math.min(buckets.length - 1, Math.max(0, (i ?? (delta > 0 ? -1 : buckets.length)) + delta)),
      );
    } else if (event.key === 'Escape') {
      setActive(null);
    }
  };

  const unit = granularity === 'day' ? 'day' : granularity;
  const empty = max === 0;
  const tip = active === null ? null : buckets[active];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-4 text-sm text-night-200">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-0.5 w-4 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              {s.label}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setAsTable((v) => !v)}
          className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-spot-300 hover:bg-white/[0.06]"
        >
          {asTable ? 'Show as chart' : 'Show as table'}
        </button>
      </div>

      {asTable ? (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-white/[0.08] text-sm">
            <caption className="sr-only">Bookings made and cancellations made per {unit}</caption>
            <thead className="text-left text-xs font-semibold tracking-wide text-night-400 uppercase">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Period
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Bookings made
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Tickets
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Booking value
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Cancellations made
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Tickets
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Cancelled value
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] tabular-nums">
              {buckets.map((b) => (
                <tr key={b.start}>
                  <td className="px-3 py-2 whitespace-nowrap text-night-300">{bucketLabel(b)}</td>
                  <td className="px-3 py-2 text-right">{formatCount(b.bookingsMade.bookings)}</td>
                  <td className="px-3 py-2 text-right">{formatCount(b.bookingsMade.tickets)}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {formatMoney(b.bookingsMade.value)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {formatCount(b.cancellationsMade.cancellations)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {formatCount(b.cancellationsMade.tickets)}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {formatMoney(b.cancellationsMade.value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          ref={ref}
          className="relative rounded-xl focus-visible:ring-2 focus-visible:ring-spot-400 focus-visible:outline-none"
          tabIndex={0}
          onKeyDown={onKey}
          onBlur={() => setActive(null)}
          aria-describedby="trend-keys"
        >
          <p id="trend-keys" className="sr-only">
            Use the left and right arrow keys to read each {unit}.
          </p>
          <svg
            role="img"
            aria-label={`Bookings made and cancellations made per ${unit}, ${rangeLabel}`}
            viewBox={`0 0 ${width} ${HEIGHT}`}
            width="100%"
            height={HEIGHT}
            className="block overflow-visible"
          >
            {yTicks.map((t) => (
              <g key={t}>
                <line
                  x1={MARGIN.left}
                  x2={width - MARGIN.right}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth={1}
                />
                <text
                  x={MARGIN.left - 8}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-night-400 text-[11px] tabular-nums"
                >
                  {formatCount(t)}
                </text>
              </g>
            ))}
            {buckets.map((b, i) =>
              // Every labelEvery-th bucket and the last one, never two labels too close together.
              (i % labelEvery === 0 && buckets.length - 1 - i >= labelEvery) ||
              i === buckets.length - 1 ? (
                <text
                  key={b.start}
                  x={x(i)}
                  y={HEIGHT - 8}
                  textAnchor={
                    buckets.length === 1
                      ? 'middle'
                      : i === 0
                        ? 'start'
                        : i === buckets.length - 1
                          ? 'end'
                          : 'middle'
                  }
                  className="fill-night-400 text-[11px]"
                >
                  {shortDay(b.start)}
                </text>
              ) : null,
            )}
            {active !== null && (
              <line
                x1={x(active)}
                x2={x(active)}
                y1={MARGIN.top}
                y2={MARGIN.top + plotH}
                stroke="rgba(255,255,255,0.25)"
                strokeWidth={1}
              />
            )}
            {SERIES.map((s) => (
              <g key={s.key}>
                {buckets.length > 1 && (
                  <polyline
                    fill="none"
                    stroke={s.color}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={buckets.map((b, i) => `${x(i)},${y(countOf(b, s.key))}`).join(' ')}
                  />
                )}
                {buckets.map((b, i) =>
                  showMarkers || i === active || buckets.length === 1 ? (
                    <circle
                      key={b.start}
                      cx={x(i)}
                      cy={y(countOf(b, s.key))}
                      r={i === active ? 5 : 4}
                      fill={s.color}
                      stroke={SURFACE}
                      strokeWidth={2}
                    />
                  ) : null,
                )}
              </g>
            ))}
            <rect
              x={MARGIN.left}
              y={MARGIN.top}
              width={plotW}
              height={plotH}
              fill="transparent"
              onPointerMove={onPointer}
              onPointerDown={onPointer}
              onPointerLeave={() => setActive(null)}
            />
          </svg>
          {empty && (
            <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-night-400">
              No bookings or cancellations in this range.
            </p>
          )}
          {tip && active !== null && (
            <div
              role="status"
              className="pointer-events-none absolute top-2 z-10 w-56 rounded-xl bg-night-850/95 px-3 py-2 text-xs text-night-200 shadow-xl ring-1 ring-white/10"
              style={{
                left: `${Math.min(Math.max(x(active) / width, 0.02), 0.98) * 100}%`,
                transform: `translateX(${x(active) / width > 0.6 ? '-105%' : '5%'})`,
              }}
            >
              <p className="font-semibold text-night-100">
                {tip.start === tip.end ? formatDay(tip.start) : bucketLabel(tip)}
              </p>
              {SERIES.map((s) => {
                const totals =
                  s.key === 'bookingsMade'
                    ? {
                        n: tip.bookingsMade.bookings,
                        t: tip.bookingsMade.tickets,
                        v: tip.bookingsMade.value,
                      }
                    : {
                        n: tip.cancellationsMade.cancellations,
                        t: tip.cancellationsMade.tickets,
                        v: tip.cancellationsMade.value,
                      };
                return (
                  <p key={s.key} className="mt-1 flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-0.5 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    <span>
                      {s.label}: {formatCount(totals.n)} ({formatCount(totals.t)} tickets,{' '}
                      {formatMoney(totals.v)})
                    </span>
                  </p>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
