import type { Prisma } from '../../generated/prisma/client.js';
import type { BookingStatus } from '../../generated/prisma/enums.js';
import type { Database } from '../../shared/db/prisma.js';
import type { Transaction } from '../../shared/db/transaction.js';

/** The booking with the event summary every booking response carries (api-design §2). */
const withEvent = {
  event: {
    select: {
      id: true,
      code: true,
      name: true,
      venue: { select: { name: true, city: true } },
      category: true,
      startsAt: true,
      deletedAt: true,
    },
  },
  // Every cancellation, whole or partial, oldest first (ADR-027).
  cancellations: {
    select: { tickets: true, cancelledAt: true },
    orderBy: [
      { cancelledAt: 'asc' },
      { id: 'asc' },
    ] as Prisma.BookingCancellationOrderByWithRelationInput[],
  },
} as const;

export type BookingRecord = Prisma.BookingGetPayload<{ include: typeof withEvent }>;

export interface NewBooking {
  userId: string;
  eventId: string;
  tickets: number;
  unitPrice: Prisma.Decimal;
  totalPrice: Prisma.Decimal;
  bookedAt: Date;
}

export interface LockedBooking {
  userId: string;
  status: BookingStatus;
  tickets: number;
  cancelledTickets: number;
}

interface LockedBookingRow {
  user_id: string;
  status: BookingStatus;
  tickets: number;
  cancelled_tickets: number;
}

export interface BookingsRepository {
  create(tx: Transaction, booking: NewBooking): Promise<BookingRecord>;
  listForUser(userId: string): Promise<BookingRecord[]>;
  /** Unlocked read: a booking's event never changes, so this tells cancel which event to lock. */
  findEventId(bookingId: string): Promise<string | null>;
  /** SELECT ... FOR UPDATE on the booking row (always after the event row: ADR-003). */
  lockBooking(tx: Transaction, bookingId: string): Promise<LockedBooking | null>;
  /**
   * Cancels `tickets` more tickets (ADR-027): a conditional UPDATE that only matches a confirmed
   * booking with that many tickets left, then one booking_cancellations row. The booking becomes
   * 'cancelled' when its last ticket goes. Returns null if no row matched, so tickets (and their
   * seats) can never be cancelled twice.
   */
  cancelTickets(
    tx: Transaction,
    bookingId: string,
    tickets: number,
    now: Date,
  ): Promise<BookingRecord | null>;
}

export function createBookingsRepository(db: Database): BookingsRepository {
  return {
    create: (tx, booking) =>
      tx.booking.create({ data: { ...booking, status: 'confirmed' }, include: withEvent }),

    listForUser: (userId) =>
      db.booking.findMany({
        where: { userId },
        include: withEvent,
        orderBy: [{ bookedAt: 'desc' }, { id: 'asc' }],
      }),

    async findEventId(bookingId) {
      const booking = await db.booking.findUnique({
        where: { id: bookingId },
        select: { eventId: true },
      });
      return booking?.eventId ?? null;
    },

    async lockBooking(tx, bookingId) {
      const rows = await tx.$queryRaw<LockedBookingRow[]>`
        SELECT user_id::text AS user_id, status::text AS status, tickets, cancelled_tickets
          FROM bookings
         WHERE id = ${bookingId}::uuid
           FOR UPDATE`;
      const row = rows[0];
      return row
        ? {
            userId: row.user_id,
            status: row.status,
            tickets: row.tickets,
            cancelledTickets: row.cancelled_tickets,
          }
        : null;
    },

    async cancelTickets(tx, bookingId, tickets, now) {
      const updated = await tx.$executeRaw`
        UPDATE bookings
           SET cancelled_tickets = cancelled_tickets + ${tickets},
               status = CASE WHEN cancelled_tickets + ${tickets} = tickets
                             THEN 'cancelled'::booking_status ELSE status END,
               cancelled_at = CASE WHEN cancelled_tickets + ${tickets} = tickets
                                   THEN ${now}::timestamptz ELSE cancelled_at END
         WHERE id = ${bookingId}::uuid
           AND status = 'confirmed'
           AND cancelled_tickets + ${tickets} <= tickets`;
      if (updated === 0) return null;
      await tx.bookingCancellation.create({ data: { bookingId, tickets, cancelledAt: now } });
      return tx.booking.findUniqueOrThrow({ where: { id: bookingId }, include: withEvent });
    },
  };
}
