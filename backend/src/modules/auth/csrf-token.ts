import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface CsrfTokens {
  /** A new token bound to the session with this jti. */
  issue(jti: string): string;
  /** True only if header and cookie are equal and signed for this session (ADR-014). */
  verify(request: { header: string | undefined; cookie: string | undefined; jti: string }): boolean;
}

/** Constant-time comparison; strings of different length are simply unequal. */
function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Signed double-submit CSRF tokens: `<random>.<HMAC-SHA256(secret, random + "." + jti)>`.
 * Binding the signature to the session's jti means a token planted by an attacker
 * (cookie tossing) or copied from another session is useless.
 */
export function createCsrfTokens(secret: string): CsrfTokens {
  const sign = (random: string, jti: string) =>
    createHmac('sha256', secret).update(`${random}.${jti}`).digest('base64url');

  return {
    issue(jti) {
      const random = randomBytes(32).toString('base64url');
      return `${random}.${sign(random, jti)}`;
    },

    verify({ header, cookie, jti }) {
      if (!header || !cookie || !safeEqual(header, cookie)) return false;
      const parts = header.split('.');
      if (parts.length !== 2) return false;
      const [random, signature] = parts as [string, string];
      if (!random || !signature) return false;
      return safeEqual(signature, sign(random, jti));
    },
  };
}
