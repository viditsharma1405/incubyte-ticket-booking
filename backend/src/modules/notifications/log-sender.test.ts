import { describe, expect, it } from 'vitest';
import { createLogSender } from './log-sender.js';

describe('createLogSender (EMAIL_PROVIDER=log)', () => {
  it('sends nothing and logs only the idempotency key', async () => {
    const lines: string[] = [];
    const logger = {
      info: (line: string) => lines.push(line),
      warn: () => undefined,
      error: () => undefined,
    };

    const result = await createLogSender(logger).send(
      { to: 'ana@example.com', subject: 'Tickets: Gig', html: '<p>Hi Ana</p>', text: 'Hi Ana' },
      { idempotencyKey: 'outbox-1' },
    );

    expect(result).toEqual({ ok: true, providerMessageId: null });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('outbox-1');
    expect(lines[0]).not.toMatch(/ana@example\.com|Tickets: Gig|Hi Ana/);
  });
});
