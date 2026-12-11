const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** "Starts in 2 days" / "5 hours" / "20 minutes", rounded down; "Started" from the start time. */
export function startsIn(startsAt: string, now: Date): string {
  const left = new Date(startsAt).getTime() - now.getTime();
  if (left <= 0) return 'Started';
  if (left >= DAY) return `Starts in ${plural(Math.floor(left / DAY), 'day')}`;
  if (left >= HOUR) return `Starts in ${plural(Math.floor(left / HOUR), 'hour')}`;
  if (left >= MINUTE) return `Starts in ${plural(Math.floor(left / MINUTE), 'minute')}`;
  return 'Starts in less than a minute';
}
