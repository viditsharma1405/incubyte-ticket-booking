import type { NotificationKind } from '../../generated/prisma/enums.js';
import type { Clock } from '../../shared/clock/clock.js';
import type { Database } from '../../shared/db/prisma.js';
import { inTransaction } from '../../shared/db/transaction.js';
import type { Logger } from '../../shared/logger.js';
import type { EmailMessage, EmailSender, SendResult } from './email-sender.js';

/** A claimed outbox row, as a preparer sees it. */
export interface ClaimedNotification {
  id: string;
  kind: NotificationKind;
  userId: string;
  eventId: string;
  waitlistEntryId: string | null;
  /** The attempt number this claim is (attempts after the claim). */
  attempt: number;
}

/**
 * Rechecks the facts behind a notification right before sending and renders it, or says why it
 * should not be sent any more (AMB-37). Owned by the module that queued it (the waitlist), so
 * this module never imports it.
 */
export type PrepareResult = { send: EmailMessage } | { skip: string };
export type Preparer = (notification: ClaimedNotification, now: Date) => Promise<PrepareResult>;

export interface DeliverySettings {
  maxAttempts: number;
  leaseSeconds: number;
  batchSize: number;
  sendTimeoutMs: number;
  retryBaseSeconds: number;
  retryMaxSeconds: number;
  /** Minimum gap between two sends (provider rate limit). */
  minSendGapMs: number;
}

export interface Delivery {
  /** One bounded pass: claim due rows, send each, record the outcome. Returns rows handled. */
  deliverDue(now: Date): Promise<number>;
}

interface ClaimedRow {
  id: string;
  kind: NotificationKind;
  user_id: string;
  event_id: string;
  waitlist_entry_id: string | null;
  attempts: number;
}

type Outcome =
  | { kind: 'sent'; providerMessageId: string | null }
  | { kind: 'skipped'; reason: string }
  | { kind: 'error'; retryable: boolean; code: string; httpStatus: number | null };

const CODE_MAX = 100;
const cleanCode = (code: string) => code.replace(/[^\w.:-]/g, '_').slice(0, CODE_MAX) || 'unknown';
const cleanStatus = (status: number | null) =>
  status !== null && Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;

/**
 * Sends queued notifications after commit (ADR-023). At-least-once with a provider idempotency
 * key (the outbox id), leases so a crashed sender's rows are taken back, bounded retries with
 * jittered exponential backoff, and an attempt row per try. Logs ids and codes only: never an
 * address, a name or the email itself.
 */
export function createDelivery({
  db,
  sender,
  clock,
  logger,
  preparers,
  settings,
  random = Math.random,
  sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}: {
  db: Database;
  sender: EmailSender;
  clock: Clock;
  logger: Logger;
  preparers: Record<NotificationKind, Preparer>;
  settings: DeliverySettings;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Delivery {
  let lastSendAt = Number.NEGATIVE_INFINITY;

  async function pace(): Promise<void> {
    const wait = lastSendAt + settings.minSendGapMs - performance.now();
    if (wait > 0) await sleep(wait);
    lastSendAt = performance.now();
  }

  /** The provider call, bounded in time; never throws. */
  async function send(message: EmailMessage, idempotencyKey: string): Promise<SendResult> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<SendResult>((resolve) => {
      timer = setTimeout(
        () => resolve({ ok: false, retryable: true, code: 'timeout', httpStatus: null }),
        settings.sendTimeoutMs,
      );
    });
    try {
      return await Promise.race([sender.send(message, { idempotencyKey }), timeout]);
    } catch {
      // The provider's message may contain the address: it is dropped, only a code is kept.
      return { ok: false, retryable: true, code: 'send_error', httpStatus: null };
    } finally {
      clearTimeout(timer);
    }
  }

  function backoffMs(attempt: number): number {
    const base = settings.retryBaseSeconds * 1000 * 2 ** (attempt - 1);
    const capped = Math.min(base, settings.retryMaxSeconds * 1000);
    return Math.round(capped * (0.8 + 0.4 * random()));
  }

  /** Expired leases with no attempts left can't be claimed again: they fail. */
  async function failExhaustedLeases(now: Date): Promise<void> {
    const failed = await db.$executeRaw`
      UPDATE notification_outbox
         SET status = 'failed', locked_until = NULL, last_error_code = 'lease_expired'
       WHERE status = 'sending' AND locked_until <= ${now} AND attempts >= ${settings.maxAttempts}`;
    if (failed > 0) logger.warn(`Notifications failed after an expired lease: ${failed}`);
  }

  async function claim(now: Date): Promise<ClaimedRow[]> {
    const lockedUntil = new Date(now.getTime() + settings.leaseSeconds * 1000);
    return db.$queryRaw<ClaimedRow[]>`
      UPDATE notification_outbox o
         SET status = 'sending', locked_until = ${lockedUntil}, attempts = o.attempts + 1
       WHERE o.id IN (
             SELECT id FROM notification_outbox
              WHERE ((status = 'pending' AND next_attempt_at <= ${now})
                  OR (status = 'sending' AND locked_until <= ${now}))
                AND attempts < ${settings.maxAttempts}
              ORDER BY next_attempt_at, id
              LIMIT ${settings.batchSize}
                FOR UPDATE SKIP LOCKED)
      RETURNING o.id::text AS id, o.kind::text AS kind, o.user_id::text AS user_id,
                o.event_id::text AS event_id, o.waitlist_entry_id::text AS waitlist_entry_id,
                o.attempts`;
  }

  async function attempt(row: ClaimedRow, now: Date): Promise<Outcome> {
    const notification: ClaimedNotification = {
      id: row.id,
      kind: row.kind,
      userId: row.user_id,
      eventId: row.event_id,
      waitlistEntryId: row.waitlist_entry_id,
      attempt: row.attempts,
    };
    let prepared: PrepareResult;
    try {
      prepared = await preparers[row.kind](notification, now);
    } catch {
      return { kind: 'error', retryable: true, code: 'prepare_error', httpStatus: null };
    }
    if ('skip' in prepared) return { kind: 'skipped', reason: prepared.skip };
    await pace();
    const result = await send(prepared.send, row.id);
    return result.ok
      ? { kind: 'sent', providerMessageId: result.providerMessageId?.slice(0, CODE_MAX) ?? null }
      : {
          kind: 'error',
          retryable: result.retryable,
          code: cleanCode(result.code),
          httpStatus: cleanStatus(result.httpStatus),
        };
  }

  /**
   * Attempt row + outbox update in one transaction, and only while this worker still holds the
   * claim (status sending, same attempt count): a worker whose lease was taken over records
   * nothing.
   */
  async function record(row: ClaimedRow, startedAt: Date, outcome: Outcome): Promise<string> {
    const finishedAt = clock.now();
    const claimed = { id: row.id, status: 'sending' as const, attempts: row.attempts };
    let status: 'sent' | 'skipped' | 'pending' | 'failed';
    return inTransaction(db, async (tx) => {
      let updated: number;
      if (outcome.kind === 'sent') {
        status = 'sent';
        ({ count: updated } = await tx.notificationOutbox.updateMany({
          where: claimed,
          data: {
            status,
            sentAt: finishedAt,
            providerMessageId: outcome.providerMessageId,
            lockedUntil: null,
            lastErrorCode: null,
          },
        }));
      } else if (outcome.kind === 'skipped') {
        status = 'skipped';
        ({ count: updated } = await tx.notificationOutbox.updateMany({
          where: claimed,
          data: { status, skipReason: outcome.reason, lockedUntil: null },
        }));
      } else {
        const retry = outcome.retryable && row.attempts < settings.maxAttempts;
        status = retry ? 'pending' : 'failed';
        ({ count: updated } = await tx.notificationOutbox.updateMany({
          where: claimed,
          data: {
            status,
            lockedUntil: null,
            lastErrorCode: outcome.code,
            ...(retry
              ? { nextAttemptAt: new Date(finishedAt.getTime() + backoffMs(row.attempts)) }
              : {}),
          },
        }));
      }
      if (updated !== 1) return 'lease_lost';
      await tx.notificationAttempt.create({
        data: {
          outboxId: row.id,
          attemptNo: row.attempts,
          startedAt,
          finishedAt,
          outcome:
            outcome.kind === 'sent'
              ? 'sent'
              : outcome.kind === 'skipped'
                ? 'skipped'
                : outcome.retryable
                  ? 'retryable_error'
                  : 'permanent_error',
          errorCode:
            outcome.kind === 'error'
              ? outcome.code
              : outcome.kind === 'skipped'
                ? outcome.reason
                : null,
          httpStatus: outcome.kind === 'error' ? outcome.httpStatus : null,
          providerMessageId: outcome.kind === 'sent' ? outcome.providerMessageId : null,
        },
      });
      return status;
    });
  }

  return {
    async deliverDue(now) {
      await failExhaustedLeases(now);
      const rows = await claim(now);
      for (const row of rows) {
        try {
          const outcome = await attempt(row, now);
          const status = await record(row, now, outcome);
          const detail = outcome.kind === 'error' ? ` (${outcome.code})` : '';
          const line = `Notification ${row.id} attempt ${row.attempts}: ${status}${detail}`;
          if (status === 'sent' || status === 'skipped') logger.info(line);
          else logger.warn(line);
        } catch (error) {
          // Only the database can fail here; the row is retried once its lease expires.
          logger.error(`Notification ${row.id}: could not record the attempt`, error);
        }
      }
      return rows.length;
    },
  };
}
