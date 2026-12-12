import { fieldError } from '../../shared/http/validation.js';

/** Analytics counts India calendar days (ADR-026, AMB-35). */
export const ANALYTICS_TIME_ZONE = 'Asia/Kolkata';

/** Range used when neither date is given (AMB-44). */
const DEFAULT_RANGE_DAYS = 30;
const DAY_MS = 86_400_000;
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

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

/** True for an existing calendar date written YYYY-MM-DD. */
export function isCalendarDate(value: string): boolean {
  if (!CALENDAR_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** A calendar date moved by whole days (no time zone involved). */
export function addDays(date: string, days: number): string {
  const moved = new Date(Date.parse(`${date}T00:00:00.000Z`) + days * DAY_MS);
  return moved.toISOString().slice(0, 10);
}

function daysBetweenInclusive(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS + 1;
}

export interface DateRange {
  /** First India day, inclusive. */
  from: string;
  /** Last India day, inclusive. */
  to: string;
}

/**
 * Fills in missing dates (AMB-44) and enforces from <= to and the maximum length.
 * Both dates must already be valid calendar dates.
 */
export function resolveRange(
  query: { from?: string | undefined; to?: string | undefined },
  now: Date,
  maxDays: number,
): DateRange {
  const defaultDays = Math.min(DEFAULT_RANGE_DAYS, maxDays);
  const to = query.to ?? indiaToday(now);
  const from = query.from ?? addDays(to, -(defaultDays - 1));
  if (from > to) throw fieldError('to', 'must not be before from');
  if (daysBetweenInclusive(from, to) > maxDays) {
    throw fieldError('from', `the range must be at most ${maxDays} days`);
  }
  return { from, to };
}
