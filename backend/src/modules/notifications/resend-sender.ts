import type { Resend } from 'resend';
import type { EmailSender, SendResult } from './email-sender.js';

/** The one SDK call used: narrow, so tests stub it without the network. */
export type ResendEmails = Pick<Resend['emails'], 'send'>;

/** Resend error names are a fixed set of snake_case words; anything else is not kept. */
const SAFE_NAME = /^[a-z_]{1,60}$/;

/**
 * Resend adapter (ADR-023). Requests are aborted after `timeoutMs`; the outbox id is sent as the
 * Idempotency-Key header, so a retry of a request Resend already accepted is not delivered twice.
 * The provider's message text is dropped (it can quote the recipient): only its error name and
 * HTTP status are returned.
 */
export function createResendSender({
  emails,
  fromAddress,
  fromName,
  replyTo,
  timeoutMs,
}: {
  emails: ResendEmails;
  fromAddress: string;
  fromName: string;
  replyTo?: string | undefined;
  timeoutMs: number;
}): EmailSender {
  const from = `${fromName} <${fromAddress}>`;

  return {
    async send(message, { idempotencyKey }): Promise<SendResult> {
      try {
        const { data, error } = await emails.send(
          {
            from,
            to: [message.to],
            subject: message.subject,
            html: message.html,
            text: message.text,
            ...(replyTo ? { replyTo } : {}),
          },
          { idempotencyKey, signal: AbortSignal.timeout(timeoutMs) },
        );
        if (data) return { ok: true, providerMessageId: data.id };
        return classify(error?.name, error?.statusCode ?? null);
      } catch {
        return classify(undefined, null);
      }
    },
  };
}

/** Retry what may succeed later (no answer, timeout, rate or quota limits, server errors). */
function classify(name: string | undefined, status: number | null): SendResult {
  if (status === null) {
    return { ok: false, retryable: true, code: 'network_error', httpStatus: null };
  }
  const code = name && SAFE_NAME.test(name) ? name : 'provider_error';
  const retryable =
    status === 408 ||
    status === 429 ||
    status >= 500 ||
    // The same key is still being processed by Resend: ask again later.
    code === 'concurrent_idempotent_requests';
  return { ok: false, retryable, code, httpStatus: status };
}
