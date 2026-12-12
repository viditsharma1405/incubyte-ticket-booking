import { createBackgroundWorker } from '../../src/background.js';
import type {
  EmailMessage,
  EmailSender,
  SendResult,
} from '../../src/modules/notifications/index.js';
import type { Clock } from '../../src/shared/clock/clock.js';
import type { Database } from '../../src/shared/db/prisma.js';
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
  }: { clock: Clock; sender?: EmailSender; config?: Record<string, string> },
) {
  return createBackgroundWorker({
    db,
    config: testConfig(config),
    clock,
    logger: silentLogger,
    sender,
  });
}
