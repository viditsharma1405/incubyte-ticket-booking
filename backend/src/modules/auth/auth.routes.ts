import { Router, type RequestHandler, type Response } from 'express';
import { parseInput } from '../../shared/http/validation.js';
import { toUserDto } from '../users/index.js';
import {
  CSRF_COOKIE,
  clearSessionCookies,
  setCsrfCookie,
  setSessionCookies,
} from './auth.cookies.js';
import { currentAuth, readCookie } from './auth.middleware.js';
import { loginSchema, registerSchema } from './auth.schemas.js';
import type { AuthService, LoginResult } from './auth.service.js';
import type { CsrfTokens } from './csrf-token.js';

export function createAuthRouter({
  auth,
  csrf,
  authenticate,
  credentialsLimiter,
  secureCookies,
  demoAdminEmail,
}: {
  auth: AuthService;
  csrf: CsrfTokens;
  authenticate: RequestHandler;
  credentialsLimiter: RequestHandler;
  secureCookies: boolean;
  /** ADR-030: set only when DEMO_ADMIN_LOGIN is on. */
  demoAdminEmail?: string | undefined;
}): Router {
  const router = Router();

  router.post('/register', credentialsLimiter, async (req, res) => {
    const input = parseInput(registerSchema, req.body);
    const user = await auth.register(input);
    res.status(201).json({ data: { user: toUserDto(user) } });
  });

  const sendSession = (res: Response, result: LoginResult) => {
    setSessionCookies(res, result, secureCookies);
    // The token travels only in the HttpOnly cookie, never in the body (ADR-007).
    res.json({ data: { user: toUserDto(result.user), expiresAt: result.expiresAt.toISOString() } });
  };

  router.post('/login', credentialsLimiter, async (req, res) => {
    const input = parseInput(loginSchema, req.body);
    sendSession(res, await auth.login(input));
  });

  // ADR-030: the login page asks whether to offer the one-click demo admin button.
  router.get('/demo', (_req, res) => {
    res.json({ data: { adminLogin: demoAdminEmail !== undefined } });
  });

  if (demoAdminEmail !== undefined) {
    // The account is fixed by the server; the request body is ignored.
    router.post('/demo-admin', credentialsLimiter, async (_req, res) => {
      sendSession(res, await auth.demoAdminLogin(demoAdminEmail));
    });
  }

  // The SPA cannot read the HttpOnly cookie, so it asks who is logged in.
  router.get('/me', authenticate, (req, res) => {
    const { user, jti, expiresAt } = currentAuth(req);
    const csrfCookie = readCookie(req, CSRF_COOKIE);
    if (!csrf.verify({ header: csrfCookie, cookie: csrfCookie, jti })) {
      setCsrfCookie(res, csrf.issue(jti), secureCookies);
    }
    res.json({ data: { user: toUserDto(user), expiresAt: expiresAt.toISOString() } });
  });

  // No session required: an expired session must still be able to clear its cookies.
  router.post('/logout', (_req, res) => {
    clearSessionCookies(res, secureCookies);
    res.status(204).end();
  });

  return router;
}
