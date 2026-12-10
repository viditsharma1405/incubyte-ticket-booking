/*
 * Display rules that mirror the server (architecture §8). They only decide what the UI offers;
 * the server checks everything again under its row lock.
 */

export type BookingAvailability = 'open' | 'sold-out' | 'started';

/** "Started" means startsAt <= now (AMB-08); it is reported before "sold out". */
export function bookingAvailability(
  event: { seatsAvailable: number; startsAt: string },
  now: Date,
): BookingAvailability {
  if (new Date(event.startsAt).getTime() <= now.getTime()) return 'started';
  if (event.seatsAvailable === 0) return 'sold-out';
  return 'open';
}

/** Returns the message to show, or null when the quantity is acceptable. */
export function validateTicketQuantity(value: string, seatsAvailable: number): string | null {
  const text = value.trim();
  if (text === '') return 'Enter the number of tickets.';
  if (!/^-?\d+$/.test(text)) return 'Enter a whole number of tickets.';
  const tickets = Number(text);
  if (tickets < 1) return 'Book at least 1 ticket.';
  if (tickets > seatsAvailable) {
    return seatsAvailable === 1
      ? 'Only 1 seat is available.'
      : `Only ${seatsAvailable} seats are available.`;
  }
  return null;
}
