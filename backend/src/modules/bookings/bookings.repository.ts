import type { Prisma } from '../../generated/prisma/client.js';
import type { BookingStatus } from '../../generated/prisma/enums.js';
import { isRecordNotFound } from '../../shared/db/errors.js';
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
}

interface LockedBookingRow {
  user_id: string;
  status: BookingStatus;
  tickets: number;
}

export interface BookingsRepository {
  create(tx: Transaction, booking: NewBooking): Promise<BookingRecord>;
  listForUser(userId: string): Promise<BookingRecord[]>;
  /** Unlocked read: a booking's event never changes, so this tells cancel which event to lock. */
  findEventId(bookingId: string): Promise<string | null>;
  /** SELECT ... FOR UPDATE on the booking row (always after the event row: ADR-003). */
  lockBooking(tx: Transaction, bookingId: string): Promise<LockedBooking | null>;
  /**
   * UPDATE ... SET status = 'cancelled' WHERE id AND status = 'confirmed'. Returns null if no
   * row matched, so a booking can never be cancelled (and its seats returned) twice.
   */
  markCancelled(tx: Transaction, bookingId: string, now: Date): Promise<BookingRecord | null>;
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
        SELECT user_id::text AS user_id, status::text AS status, tickets
          FROM bookings
         WHERE id = ${bookingId}::uuid
           FOR UPDATE`;
      const row = rows[0];
      return row ? { userId: row.user_id, status: row.status, tickets: row.tickets } : null;
    },

    async markCancelled(tx, bookingId, now) {
      try {
        return await tx.booking.update({
          where: { id: bookingId, status: 'confirmed' },
          data: { status: 'cancelled', cancelledAt: now },
          include: withEvent,
        });
      } catch (error) {
        if (isRecordNotFound(error)) return null;
        throw error;
      }
    },
  };
}
