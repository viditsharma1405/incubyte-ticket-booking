import type { Env } from './config/env.js';
import { createOutbox, type EmailSender } from './modules/notifications/index.js';
import { createWaitlistQueue } from './modules/waitlist/index.js';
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
}: BackgroundDependencies): Worker {
  const queue = createWaitlistQueue({
    db,
    outbox: createOutbox(),
    windowMs: config.WAITLIST_NOTIFICATION_MINUTES * 60_000,
    batchSize: config.WORKER_BATCH_SIZE,
  });
  return createWorker({
    clock,
    logger,
    steps: [
      { name: 'waitlist: expire windows', run: (now) => queue.expireWindows(now) },
      { name: 'waitlist: close removed or started events', run: (now) => queue.closeInactive(now) },
      { name: 'waitlist: process wake-ups', run: (now) => queue.processWakeups(now) },
    ],
  });
}
