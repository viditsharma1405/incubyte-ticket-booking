/**
 * Venue scheduling (ADR-019): a venue hosts at most one active event per calendar date in India.
 * The database decides with the unique index events_venue_day_key on
 * (venue_id, (starts_at AT TIME ZONE 'Asia/Kolkata')::date) WHERE deleted_at IS NULL;
 * this module only formats the same date for messages.
 */
export const VENUE_TIME_ZONE = 'Asia/Kolkata';

const dateInIndia = new Intl.DateTimeFormat('en-CA', {
  timeZone: VENUE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The calendar date (YYYY-MM-DD) of an instant in India. */
export function venueDateOf(instant: Date): string {
  return dateInIndia.format(instant);
}

/** Trims and collapses inner whitespace, the stored form of venue names and cities. */
export function normaliseVenueText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}
