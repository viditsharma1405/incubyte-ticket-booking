import type { Database } from '../../shared/db/prisma.js';
import { inTransaction, type Transaction } from '../../shared/db/transaction.js';
import type { Outbox } from '../notifications/index.js';

/** The event row as locked by the worker. */
export interface QueueEvent {
  id: string;
  startsAt: Date;
  deletedAt: Date | null;
  seatsAvailable: number;
}

interface QueueEventRow {
  id: string;
  starts_at: Date;
  deleted_at: Date | null;
  seats_available: number;
}

export interface WaitlistQueue {
  /**
   * The only code that notifies anyone (ADR-024). Must run while the event row is locked.
   * Never changes seats. Notifies at most one customer per call.
   */
  processEvent(tx: Transaction, event: QueueEvent, now: Date): Promise<void>;
  /** Worker step: consume pending wake-ups. Returns how many events were processed. */
  processWakeups(now: Date): Promise<number>;
  /** Worker step: events with a notification window that has ended. */
  expireWindows(now: Date): Promise<number>;
  /** Worker step: events with active entries that were removed or have started. */
  closeInactive(now: Date): Promise<number>;
}

export function createWaitlistQueue({
  db,
  outbox,
  windowMs,
  batchSize,
}: {
  db: Database;
  outbox: Outbox;
  /** WAITLIST_NOTIFICATION_MINUTES in milliseconds. */
  windowMs: number;
  /** WORKER_BATCH_SIZE: most events one step handles per tick. */
  batchSize: number;
}): WaitlistQueue {
  /**
   * Locks the event row without waiting: an event busy with a booking is simply tried again on
   * the next tick, so the worker never queues behind (or deadlocks with) API requests.
   */
  async function lockIfFree(tx: Transaction, eventId: string): Promise<QueueEvent | null> {
    const rows = await tx.$queryRaw<QueueEventRow[]>`
      SELECT id::text AS id, starts_at, deleted_at, seats_available
        FROM events
       WHERE id = ${eventId}::uuid
         FOR UPDATE SKIP LOCKED`;
    const row = rows[0];
    return row
      ? {
          id: row.id,
          startsAt: row.starts_at,
          deletedAt: row.deleted_at,
          seatsAvailable: row.seats_available,
        }
      : null;
  }

  async function processEvent(tx: Transaction, event: QueueEvent, now: Date): Promise<void> {
    // 1. Removed or started: nobody can book, so close every active entry (admins' too).
    if (event.deletedAt || event.startsAt <= now) {
      await tx.$executeRaw`
        UPDATE waitlist_entries SET status = 'closed', resolved_at = ${now}
         WHERE event_id = ${event.id}::uuid AND status IN ('waiting', 'notified')`;
      return;
    }
    // 2. A window that has ended expires (seats are not touched).
    await tx.$executeRaw`
      UPDATE waitlist_entries SET status = 'expired', resolved_at = ${now}
       WHERE event_id = ${event.id}::uuid
         AND status = 'notified'
         AND notification_expires_at <= ${now}`;
    // 3. One window per event: while one is open, nobody else is notified.
    const open = await tx.waitlistEntry.count({ where: { eventId: event.id, status: 'notified' } });
    if (open > 0) return;
    // 4. Nothing to tell anyone.
    if (event.seatsAvailable <= 0) return;
    // 5. The earliest waiting entry of a customer account: admins can't book (AMB-18), so they
    //    are filtered out here and never delay a customer (AMB-36).
    const next = await tx.$queryRaw<{ id: string; user_id: string }[]>`
      SELECT w.id::text AS id, w.user_id::text AS user_id
        FROM waitlist_entries w
        JOIN users u ON u.id = w.user_id
       WHERE w.event_id = ${event.id}::uuid
         AND w.status = 'waiting'
         AND u.role = 'user'
       ORDER BY w.seq
       LIMIT 1
         FOR UPDATE OF w`;
    const entry = next[0];
    if (!entry) return;
    // 6. The window: 30 minutes or until the event starts, whichever is first (AMB-33).
    const expiresAt = new Date(Math.min(now.getTime() + windowMs, event.startsAt.getTime()));
    const { count } = await tx.waitlistEntry.updateMany({
      where: { id: entry.id, status: 'waiting' },
      data: { status: 'notified', notifiedAt: now, notificationExpiresAt: expiresAt },
    });
    if (count !== 1) return;
    // 7. The email is queued in the same transaction and sent after commit (ADR-023).
    await outbox.enqueue(
      tx,
      {
        kind: 'waitlist_tickets_available',
        userId: entry.user_id,
        eventId: event.id,
        waitlistEntryId: entry.id,
        dedupeKey: `waitlist_available:${entry.id}`,
        payload: { notificationExpiresAt: expiresAt.toISOString() },
      },
      now,
    );
  }

  /** Each event in its own short transaction; a busy event is skipped until the next tick. */
  async function forEachEvent(
    eventIds: string[],
    work: (tx: Transaction, event: QueueEvent) => Promise<boolean>,
  ): Promise<number> {
    let processed = 0;
    for (const eventId of eventIds) {
      const done = await inTransaction(db, async (tx) => {
        const event = await lockIfFree(tx, eventId);
        return event ? work(tx, event) : false;
      });
      if (done) processed += 1;
    }
    return processed;
  }

  return {
    processEvent,

    async processWakeups(now) {
      const due = await db.$queryRaw<{ event_id: string }[]>`
        SELECT event_id::text AS event_id FROM waitlist_wakeups
         ORDER BY requested_at, event_id
         LIMIT ${batchSize}`;
      return forEachEvent(
        due.map((row) => row.event_id),
        async (tx, event) => {
          // Taken only after the event lock (same lock order as the API). Gone: another worker
          // processed it already.
          const taken = await tx.$executeRaw`
            DELETE FROM waitlist_wakeups WHERE event_id = ${event.id}::uuid`;
          if (taken === 0) return false;
          await processEvent(tx, event, now);
          return true;
        },
      );
    },

    async expireWindows(now) {
      const due = await db.$queryRaw<{ event_id: string }[]>`
        SELECT DISTINCT event_id::text AS event_id FROM waitlist_entries
         WHERE status = 'notified' AND notification_expires_at <= ${now}
         LIMIT ${batchSize}`;
      return forEachEvent(
        due.map((row) => row.event_id),
        async (tx, event) => {
          await processEvent(tx, event, now);
          return true;
        },
      );
    },

    async closeInactive(now) {
      const due = await db.$queryRaw<{ event_id: string }[]>`
        SELECT DISTINCT w.event_id::text AS event_id
          FROM waitlist_entries w
          JOIN events e ON e.id = w.event_id
         WHERE w.status IN ('waiting', 'notified')
           AND (e.deleted_at IS NOT NULL OR e.starts_at <= ${now})
         LIMIT ${batchSize}`;
      return forEachEvent(
        due.map((row) => row.event_id),
        async (tx, event) => {
          await processEvent(tx, event, now);
          return true;
        },
      );
    },
  };
}
