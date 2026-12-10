const pad = (value: number) => String(value).padStart(2, '0');

/** "2027-03-01T19:30" (local time, from <input type="datetime-local">) -> ISO 8601 in UTC. */
export function fromDateTimeInput(value: string): string {
  return value ? new Date(value).toISOString() : '';
}

/** ISO 8601 -> "YYYY-MM-DDTHH:mm" in local time, for <input type="datetime-local">. */
export function toDateTimeInput(iso: string): string {
  const date = new Date(iso);
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** "Mon, 1 Mar 2027, 19:30" in the user's locale and time zone (AMB-10). */
export function formatEventDate(iso: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** "2027-03-01" (from <input type="date">) -> the start of that local day as ISO 8601. */
export function startOfDayIso(day: string): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, date).toISOString();
}

/** "2027-03-31" -> the last millisecond of that local day as ISO 8601 (inclusive range end). */
export function endOfDayIso(day: string): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, date, 23, 59, 59, 999).toISOString();
}
