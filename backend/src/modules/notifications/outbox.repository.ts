import type { Prisma } from '../../generated/prisma/client.js';
import type { NotificationKind } from '../../generated/prisma/enums.js';
import type { Transaction } from '../../shared/db/transaction.js';

export interface NewNotification {
  kind: NotificationKind;
  userId: string;
  eventId: string;
  waitlistEntryId?: string;
  /** One row per logical notification (ADR-023): a repeat is ignored. */
  dedupeKey: string;
  /** Snapshots only: never secrets or addresses. */
  payload: Prisma.InputJsonObject;
}

export interface Outbox {
  /**
   * Queues a notification inside the caller's transaction: it exists only if that transaction
   * commits, and is due at once. Returns false if the same dedupe key was already queued.
   */
  enqueue(tx: Transaction, notification: NewNotification, now: Date): Promise<boolean>;
}

export function createOutbox(): Outbox {
  return {
    async enqueue(tx, notification, now) {
      const inserted = await tx.$executeRaw`
        INSERT INTO notification_outbox
          (kind, user_id, event_id, waitlist_entry_id, dedupe_key, payload, next_attempt_at,
           created_at)
        VALUES (${notification.kind}::notification_kind, ${notification.userId}::uuid,
                ${notification.eventId}::uuid, ${notification.waitlistEntryId ?? null}::uuid,
                ${notification.dedupeKey}, ${JSON.stringify(notification.payload)}::jsonb, ${now},
                ${now})
        ON CONFLICT (dedupe_key) DO NOTHING`;
      return inserted === 1;
    },
  };
}
