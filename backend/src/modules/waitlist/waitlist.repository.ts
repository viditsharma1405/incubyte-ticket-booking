import type { Prisma } from '../../generated/prisma/client.js';
import type { WaitlistWakeupReason } from '../../generated/prisma/enums.js';
import type { Database } from '../../shared/db/prisma.js';
import type { Transaction } from '../../shared/db/transaction.js';
import type { WaitlistStatus } from './waitlist.rules.js';

/** The entry with the event summary every waitlist response carries (api-design 7c). */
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

export type WaitlistRecord = Prisma.WaitlistEntryGetPayload<{ include: typeof withEvent }>;

export interface LockedEntry {
  eventId: string;
  userId: string;
  status: WaitlistStatus;
}

interface LockedEntryRow {
  event_id: string;
  user_id: string;
  status: WaitlistStatus;
}

export interface WaitlistRepository {
  create(
    tx: Transaction,
    entry: { eventId: string; userId: string; joinedAt: Date },
  ): Promise<WaitlistRecord>;
  hasActive(tx: Transaction, eventId: string, userId: string): Promise<boolean>;
  countActive(tx: Transaction, userId: string): Promise<number>;
  listForUser(userId: string): Promise<WaitlistRecord[]>;
  /**
   * Customer queue positions of the given waiting entries: 1 + waiting entries of role-'user'
   * accounts for the same event with a smaller seq. Admin entries are never counted (AMB-36).
   */
  positions(db: Database | Transaction, entryIds: string[]): Promise<Map<string, number>>;
  /** Unlocked read: an entry's event never changes, so this tells leave which event to lock. */
  findEventId(entryId: string): Promise<string | null>;
  /** SELECT ... FOR UPDATE on the entry (always after the event row: ADR-024 lock order). */
  lockEntry(tx: Transaction, entryId: string): Promise<LockedEntry | null>;
  /** waiting/notified -> left; returns false if the entry was no longer active. */
  markLeft(tx: Transaction, entryId: string, now: Date): Promise<boolean>;
  /** Records that the event's waitlist needs processing; repeated signals merge (one per event). */
  requestProcessing(
    tx: Transaction,
    eventId: string,
    now: Date,
    reason: WaitlistWakeupReason,
  ): Promise<void>;
}

export function createWaitlistRepository(db: Database): WaitlistRepository {
  return {
    create: (tx, entry) =>
      tx.waitlistEntry.create({ data: { ...entry, status: 'waiting' }, include: withEvent }),

    async hasActive(tx, eventId, userId) {
      const count = await tx.waitlistEntry.count({
        where: { eventId, userId, status: { in: ['waiting', 'notified'] } },
      });
      return count > 0;
    },

    countActive: (tx, userId) =>
      tx.waitlistEntry.count({ where: { userId, status: { in: ['waiting', 'notified'] } } }),

    listForUser: (userId) =>
      db.waitlistEntry.findMany({
        where: { userId },
        include: withEvent,
        orderBy: [{ joinedAt: 'desc' }, { seq: 'desc' }],
      }),

    async positions(client, entryIds) {
      if (entryIds.length === 0) return new Map();
      const rows = await client.$queryRaw<{ id: string; position: number }[]>`
        SELECT w.id::text AS id,
               1 + (SELECT count(*)::int
                      FROM waitlist_entries ahead
                      JOIN users u ON u.id = ahead.user_id
                     WHERE ahead.event_id = w.event_id
                       AND ahead.status = 'waiting'
                       AND u.role = 'user'
                       AND ahead.seq < w.seq) AS position
          FROM waitlist_entries w
         WHERE w.id = ANY(${entryIds}::uuid[])`;
      return new Map(rows.map((row) => [row.id, row.position]));
    },

    async findEventId(entryId) {
      const entry = await db.waitlistEntry.findUnique({
        where: { id: entryId },
        select: { eventId: true },
      });
      return entry?.eventId ?? null;
    },

    async lockEntry(tx, entryId) {
      const rows = await tx.$queryRaw<LockedEntryRow[]>`
        SELECT event_id::text AS event_id, user_id::text AS user_id, status::text AS status
          FROM waitlist_entries
         WHERE id = ${entryId}::uuid
           FOR UPDATE`;
      const row = rows[0];
      return row ? { eventId: row.event_id, userId: row.user_id, status: row.status } : null;
    },

    async markLeft(tx, entryId, now) {
      const { count } = await tx.waitlistEntry.updateMany({
        where: { id: entryId, status: { in: ['waiting', 'notified'] } },
        data: { status: 'left', resolvedAt: now },
      });
      return count === 1;
    },

    async requestProcessing(tx, eventId, now, reason) {
      await tx.$executeRaw`
        INSERT INTO waitlist_wakeups (event_id, requested_at, reason)
        VALUES (${eventId}::uuid, ${now}, ${reason}::waitlist_wakeup_reason)
        ON CONFLICT (event_id) DO NOTHING`;
    },
  };
}
