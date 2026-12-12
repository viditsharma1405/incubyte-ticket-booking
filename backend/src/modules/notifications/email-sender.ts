/** One email, already rendered. Never logged: it contains a name and an address (ADR-023). */
export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * The provider's answer, reduced to what the outbox needs. Provider error messages are not
 * carried: only a short code and the HTTP status, so nothing sensitive can be stored or logged.
 */
export type SendResult =
  | { ok: true; providerMessageId: string | null }
  | { ok: false; retryable: boolean; code: string; httpStatus: number | null };

/** Provider-neutral port: Resend in production, a log sender in development and tests. */
export interface EmailSender {
  /** `idempotencyKey` is the outbox row id: the provider drops a repeat of the same key. */
  send(message: EmailMessage, options: { idempotencyKey: string }): Promise<SendResult>;
}
