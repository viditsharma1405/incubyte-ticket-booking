/** Analytics counts India calendar days, inclusive (AMB-35). */
export const ANALYTICS_TIME_ZONE = 'Asia/Kolkata';
const DEFAULT_RANGE_DAYS = 30;
const DAY_MS = 86_400_000;

const dateInIndia = new Intl.DateTimeFormat('en-CA', {
  timeZone: ANALYTICS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The India calendar date (YYYY-MM-DD) of an instant. */
export function indiaToday(now: Date): string {
  return dateInIndia.format(now);
}

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The last 30 India days including today; sent explicitly so every section asks for the same days. */
export function defaultRange(now: Date): { from: string; to: string } {
  const to = indiaToday(now);
  return { from: addDays(to, -(DEFAULT_RANGE_DAYS - 1)), to };
}

/** A message for an unusable range, or null. The server checks the maximum length. */
export function rangeError(from: string, to: string): string | null {
  if (!from) return 'Choose a start date.';
  if (!to) return 'Choose an end date.';
  if (from > to) return 'The end date must not be before the start date.';
  return null;
}

/** "1 Dec 2026" for a calendar date, formatted in UTC so the date never shifts. */
export function formatDay(day: string, locale = 'en-GB'): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}

export function formatRangeLabel(from: string, to: string, locale = 'en-GB'): string {
  return from === to
    ? formatDay(from, locale)
    : `${formatDay(from, locale)} – ${formatDay(to, locale)}`;
}

/** "40.0%", or "—" when the rate does not apply (a zero denominator, AMB-42). */
export function formatPercent(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`;
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat('en-IN').format(value);
}
