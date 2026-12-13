import { formatMoney } from '../../shared/money/money.js';
import type { BookingRecord } from './bookings.repository.js';
import { isCancellable } from './bookings.rules.js';

/** api-design §2 Booking. `now` is the server clock, for `cancellable`. */
export function toBookingDto(booking: BookingRecord, now: Date) {
  const { event } = booking;
  const confirmedTickets = booking.tickets - booking.cancelledTickets;
  return {
    id: booking.id,
    tickets: booking.tickets,
    unitPrice: formatMoney(booking.unitPrice),
    totalPrice: formatMoney(booking.totalPrice),
    status: booking.status,
    bookedAt: booking.bookedAt,
    cancelledAt: booking.cancelledAt,
    cancellable: isCancellable({ status: booking.status, startsAt: event.startsAt, now }),
    // Partial cancellation (ADR-027): values at the booking-time unit price.
    cancelledTickets: booking.cancelledTickets,
    confirmedTickets,
    confirmedTotal: formatMoney(booking.unitPrice.times(confirmedTickets)),
    cancellations: booking.cancellations.map((cancellation) => ({
      tickets: cancellation.tickets,
      value: formatMoney(booking.unitPrice.times(cancellation.tickets)),
      cancelledAt: cancellation.cancelledAt,
    })),
    event: {
      id: event.id,
      code: event.code,
      name: event.name,
      venue: event.venue.name,
      city: event.venue.city,
      category: event.category,
      startsAt: event.startsAt,
      removed: event.deletedAt !== null,
    },
  };
}

export type BookingDto = ReturnType<typeof toBookingDto>;
