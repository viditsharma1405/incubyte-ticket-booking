import type { CookieOptions, Response } from 'express';
import { SESSION_TTL_SECONDS } from './session-token.js';

export const SESSION_COOKIE = 'tb_session';
export const CSRF_COOKIE = 'tb_csrf';

/** Cookie attributes from ADR-007 / ADR-014. */
function cookieOptions(secure: boolean) {
  const common: CookieOptions = { secure, sameSite: 'strict', maxAge: SESSION_TTL_SECONDS * 1000 };
  return {
    // The JWT: never readable by JavaScript, only sent to the API.
    session: { ...common, httpOnly: true, path: '/api' },
    // The CSRF token: readable by the SPA, which echoes it in X-CSRF-Token.
    csrf: { ...common, httpOnly: false, path: '/' },
  } satisfies Record<string, CookieOptions>;
}

export function setSessionCookies(
  res: Response,
  tokens: { sessionToken: string; csrfToken: string },
  secure: boolean,
): void {
  const options = cookieOptions(secure);
  res.cookie(SESSION_COOKIE, tokens.sessionToken, options.session);
  res.cookie(CSRF_COOKIE, tokens.csrfToken, options.csrf);
}

export function setCsrfCookie(res: Response, csrfToken: string, secure: boolean): void {
  res.cookie(CSRF_COOKIE, csrfToken, cookieOptions(secure).csrf);
}
