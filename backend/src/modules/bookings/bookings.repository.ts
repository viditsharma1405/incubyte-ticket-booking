import type { Prisma } from '../../generated/prisma/client.js';
import type { Database } from '../../shared/db/prisma.js';
import type { Transaction } from '../../shared/db/transaction.js';

/** The booking with the event summary every booking response carries (api-design §2). */
const withEvent = {
  event: {
    select: {
      id: true,
      code: true,
      name: true,
      venue: true,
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

export interface BookingsRepository {
  create(tx: Transaction, booking: NewBooking): Promise<BookingRecord>;
  listForUser(userId: string): Promise<BookingRecord[]>;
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
  };
}
