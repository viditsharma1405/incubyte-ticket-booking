import { createBackgroundWorker } from '../../src/background.js';
import type {
  EmailMessage,
  EmailSender,
  SendResult,
} from '../../src/modules/notifications/index.js';
import type { Clock } from '../../src/shared/clock/clock.js';
import type { Database } from '../../src/shared/db/prisma.js';
import type { Logger } from '../../src/shared/logger.js';
import { testConfig } from './app.js';
import { silentLogger } from './database.js';

/**
 * A fake email provider: records every message and answers with the next queued result
 * (default: accepted). Never touches the network (testing-strategy 3.8).
 */
export function createFakeSender() {
  const sent: { message: EmailMessage; idempotencyKey: string }[] = [];
  const results: (SendResult | Error)[] = [];
  let count = 0;
  const sender: EmailSender = {
    send(message, { idempotencyKey }) {
      sent.push({ message, idempotencyKey });
      count += 1;
      const next = results.shift() ?? { ok: true, providerMessageId: `msg-${count}` };
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
  };
  return {
    sender,
    sent,
    /** Queue the results of the next sends, in order. */
    willAnswer(...next: (SendResult | Error)[]) {
      results.push(...next);
    },
  };
}

/** The real worker wired like server.ts, with a controllable clock and a fake provider. */
export function createTestWorker(
  db: Database,
  {
    clock,
    sender = createFakeSender().sender,
    config = {},
    logger = silentLogger,
  }: { clock: Clock; sender?: EmailSender; config?: Record<string, string>; logger?: Logger },
) {
  return createBackgroundWorker({
    db,
    // No pacing delay unless a test asks for it.
    config: testConfig({ RESEND_MAX_PER_SECOND: '100', ...config }),
    clock,
    logger,
    sender,
  });
}

/** Keeps every log line, to check what the worker would write. */
export function createRecordingLogger() {
  const lines: string[] = [];
  const record =
    (level: string) =>
    (message: string, error?: unknown): void => {
      lines.push(JSON.stringify({ level, message, error: String(error), raw: error }));
    };
  const logger: Logger = { info: record('info'), warn: record('warn'), error: record('error') };
  return { logger, lines };
}
