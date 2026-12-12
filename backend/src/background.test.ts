import { describe, expect, it } from 'vitest';
import { createEmailSender } from './background.js';
import { parseEnv } from './config/env.js';

const base = {
  DATABASE_URL: 'postgresql://user:secret@localhost:5433/ticket_booking',
  JWT_SECRET: 'j'.repeat(32),
  CSRF_SECRET: 'c'.repeat(32),
  APP_ORIGIN: 'http://localhost:5173',
};

describe('createEmailSender', () => {
  it('uses the log sender for EMAIL_PROVIDER=log: nothing is sent', async () => {
    const lines: string[] = [];
    const logger = { info: (line: string) => lines.push(line), warn() {}, error() {} };
    const sender = createEmailSender(parseEnv(base), logger);

    await expect(
      sender.send(
        { to: 'a@example.com', subject: 's', html: 'h', text: 't' },
        {
          idempotencyKey: 'outbox-1',
        },
      ),
    ).resolves.toEqual({ ok: true, providerMessageId: null });
    expect(lines).toEqual(['Email not sent (EMAIL_PROVIDER=log): notification outbox-1']);
  });

  it('builds a Resend sender for EMAIL_PROVIDER=resend without calling it', () => {
    const config = parseEnv({
      ...base,
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_test_key_not_real',
      EMAIL_FROM_ADDRESS: 'tickets@example.com',
    });
    const logger = { info() {}, warn() {}, error() {} };
    expect(typeof createEmailSender(config, logger).send).toBe('function');
  });
});
