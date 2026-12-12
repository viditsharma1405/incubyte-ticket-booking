import type { Env } from './config/env.js';
import { Resend } from 'resend';
import {
  createDelivery,
  createLogSender,
  createOutbox,
  createResendSender,
  type EmailSender,
} from './modules/notifications/index.js';
import { createTicketsAvailablePreparer, createWaitlistQueue } from './modules/waitlist/index.js';
import { createWorker, type Worker } from './modules/worker/index.js';
import type { Clock } from './shared/clock/clock.js';
import type { Database } from './shared/db/prisma.js';
import type { Logger } from './shared/logger.js';

export interface BackgroundDependencies {
  db: Database;
  config: Env;
  clock: Clock;
  logger: Logger;
  /** Resend in production, the log sender in development (ADR-023). */
  sender: EmailSender;
}

/**
 * Wires the background worker from explicit dependencies, like createApp (ADR-011). server.ts
 * starts it with the API; a separate worker process could call the same function later.
 */
export function createBackgroundWorker({
  db,
  config,
  clock,
  logger,
  sender,
}: BackgroundDependencies): Worker {
  const queue = createWaitlistQueue({
    db,
    outbox: createOutbox(),
    windowMs: config.WAITLIST_NOTIFICATION_MINUTES * 60_000,
    batchSize: config.WORKER_BATCH_SIZE,
  });
  const delivery = createDelivery({
    db,
    sender,
    clock,
    logger,
    // Each kind of notification is rechecked and rendered by the module that queued it.
    preparers: {
      waitlist_tickets_available: createTicketsAvailablePreparer({
        db,
        appOrigin: config.APP_ORIGIN,
      }),
    },
    settings: {
      maxAttempts: config.NOTIFICATION_MAX_ATTEMPTS,
      leaseSeconds: config.WORKER_LEASE_SECONDS,
      batchSize: config.WORKER_BATCH_SIZE,
      sendTimeoutMs: config.EMAIL_SEND_TIMEOUT_MS,
      retryBaseSeconds: config.NOTIFICATION_RETRY_BASE_SECONDS,
      retryMaxSeconds: config.NOTIFICATION_RETRY_MAX_SECONDS,
      minSendGapMs: Math.ceil(1000 / config.RESEND_MAX_PER_SECOND),
    },
  });
  return createWorker({
    clock,
    logger,
    pollIntervalMs: config.WORKER_POLL_INTERVAL_MS,
    stopTimeoutMs: config.WORKER_STOP_TIMEOUT_MS,
    steps: [
      { name: 'waitlist: expire windows', run: (now) => queue.expireWindows(now) },
      { name: 'waitlist: close removed or started events', run: (now) => queue.closeInactive(now) },
      { name: 'waitlist: process wake-ups', run: (now) => queue.processWakeups(now) },
      // Last, so an email queued by this tick goes out in the same tick.
      { name: 'notifications: deliver', run: (now) => delivery.deliverDue(now) },
    ],
  });
}

/** The configured email provider (ADR-023). The API key is read here and passed nowhere else. */
export function createEmailSender(config: Env, logger: Logger): EmailSender {
  if (config.EMAIL_PROVIDER === 'log') return createLogSender(logger);
  // parseEnv guarantees both are set when the provider is resend.
  const apiKey = config.RESEND_API_KEY ?? '';
  const fromAddress = config.EMAIL_FROM_ADDRESS ?? '';
  return createResendSender({
    emails: new Resend(apiKey).emails,
    fromAddress,
    fromName: config.EMAIL_FROM_NAME,
    replyTo: config.EMAIL_REPLY_TO,
    timeoutMs: config.EMAIL_SEND_TIMEOUT_MS,
  });
}
