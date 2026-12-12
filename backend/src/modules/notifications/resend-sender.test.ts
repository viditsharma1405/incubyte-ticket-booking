import { describe, expect, it } from 'vitest';
import { createResendSender, type ResendEmails } from './resend-sender.js';

const message = {
  to: 'ana@example.com',
  subject: 'Tickets are available: Gig',
  html: '<p>Hi</p>',
  text: 'Hi',
};
const settings = { fromAddress: 'tickets@example.com', fromName: 'Event Tickets', timeoutMs: 50 };

/** A stand-in for the SDK's emails client: no network (testing-strategy 3.8). */
function stubEmails(answer: Awaited<ReturnType<ResendEmails['send']>> | Error) {
  const calls: Parameters<ResendEmails['send']>[] = [];
  const emails: ResendEmails = {
    send: (...args) => {
      calls.push(args);
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  };
  return { emails, calls };
}
const providerError = (name: string, statusCode: number | null) =>
  ({
    data: null,
    error: { name, statusCode, message: 'Invalid `to` field: ana@example.com' },
    headers: null,
  }) as unknown as Awaited<ReturnType<ResendEmails['send']>>;

describe('createResendSender', () => {
  it('sends with the configured sender and the idempotency key', async () => {
    const { emails, calls } = stubEmails({ data: { id: 'email-1' }, error: null, headers: null });
    const sender = createResendSender({
      emails,
      ...settings,
      replyTo: 'help@example.com',
    });

    await expect(sender.send(message, { idempotencyKey: 'outbox-1' })).resolves.toEqual({
      ok: true,
      providerMessageId: 'email-1',
    });
    const [payload, options] = calls[0]!;
    expect(payload).toEqual({
      from: 'Event Tickets <tickets@example.com>',
      to: ['ana@example.com'],
      subject: message.subject,
      html: message.html,
      text: message.text,
      replyTo: 'help@example.com',
    });
    expect(options?.idempotencyKey).toBe('outbox-1');
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it('leaves reply-to out when none is configured', async () => {
    const { emails, calls } = stubEmails({ data: { id: 'email-1' }, error: null, headers: null });
    await createResendSender({ emails, ...settings }).send(message, { idempotencyKey: 'k' });
    expect(calls[0]![0]).not.toHaveProperty('replyTo');
  });

  it('aborts the request after the timeout', async () => {
    const { emails, calls } = stubEmails({ data: { id: 'email-1' }, error: null, headers: null });
    await createResendSender({ emails, ...settings }).send(message, { idempotencyKey: 'k' });
    const signal = calls[0]![1]!.signal!;
    expect(signal.aborted).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(signal.aborted).toBe(true);
  });

  it.each([
    ['rate_limit_exceeded', 429],
    ['daily_quota_exceeded', 429],
    ['concurrent_idempotent_requests', 409],
    ['internal_server_error', 500],
    ['application_error', 503],
    ['application_error', 408],
  ])('retries %s (%s)', async (name, status) => {
    const { emails } = stubEmails(providerError(name, status));
    await expect(
      createResendSender({ emails, ...settings }).send(message, { idempotencyKey: 'k' }),
    ).resolves.toEqual({ ok: false, retryable: true, code: name, httpStatus: status });
  });

  it.each([
    ['validation_error', 422],
    ['invalid_from_address', 422],
    ['invalid_api_key', 403],
    ['missing_api_key', 401],
    ['not_found', 404],
    ['invalid_idempotent_request', 409],
    ['invalid_parameter', 400],
  ])('does not retry %s (%s)', async (name, status) => {
    const { emails } = stubEmails(providerError(name, status));
    await expect(
      createResendSender({ emails, ...settings }).send(message, { idempotencyKey: 'k' }),
    ).resolves.toEqual({ ok: false, retryable: false, code: name, httpStatus: status });
  });

  it('retries when the request never reached Resend (no status)', async () => {
    const { emails } = stubEmails(providerError('application_error', null));
    await expect(
      createResendSender({ emails, ...settings }).send(message, { idempotencyKey: 'k' }),
    ).resolves.toEqual({ ok: false, retryable: true, code: 'network_error', httpStatus: null });
  });

  it('retries when the client throws, without keeping the error message', async () => {
    const { emails } = stubEmails(new Error('getaddrinfo failed for ana@example.com'));
    const result = await createResendSender({ emails, ...settings }).send(message, {
      idempotencyKey: 'k',
    });
    expect(result).toEqual({ ok: false, retryable: true, code: 'network_error', httpStatus: null });
  });

  it('never carries the provider message or an odd error name', async () => {
    const { emails } = stubEmails(providerError('Weird name: ana@example.com', 400));
    const result = await createResendSender({ emails, ...settings }).send(message, {
      idempotencyKey: 'k',
    });
    expect(result).toEqual({
      ok: false,
      retryable: false,
      code: 'provider_error',
      httpStatus: 400,
    });
    expect(JSON.stringify(result)).not.toContain('ana@example.com');
  });
});
