import type { Logger } from '../../shared/logger.js';
import type { EmailSender } from './email-sender.js';

/**
 * EMAIL_PROVIDER=log, for development and end-to-end tests: nothing leaves the machine. Logs
 * only the notification id: never the address, subject or body.
 */
export function createLogSender(logger: Logger): EmailSender {
  return {
    send(_message, { idempotencyKey }) {
      logger.info(`Email not sent (EMAIL_PROVIDER=log): notification ${idempotencyKey}`);
      return Promise.resolve({ ok: true, providerMessageId: null });
    },
  };
}
