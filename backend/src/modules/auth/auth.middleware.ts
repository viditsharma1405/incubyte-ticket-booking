import type { Request, RequestHandler } from 'express';
import { AppError } from '../../shared/errors/app-error.js';
import type { UserRecord, UsersRepository } from '../users/index.js';
import { CSRF_COOKIE, SESSION_COOKIE } from './auth.cookies.js';
import type { CsrfTokens } from './csrf-token.js';
import type { SessionTokens } from './session-token.js';

/** The authenticated caller, attached to the request by `authenticate`. */
export interface AuthContext {
  /** Loaded from the database on every request: its role is authoritative (EC-MW-08). */
  user: UserRecord;
  jti: string;
  expiresAt: Date;
}

const contexts = new WeakMap<Request, AuthContext>();

/** The caller of a route behind `authenticate`. */
export function currentAuth(req: Request): AuthContext {
  const context = contexts.get(req);
  if (!context) throw new Error('currentAuth() used on a route without authenticate');
  return context;
}

export function readCookie(req: Request, name: string): string | undefined {
  const value: unknown = (req.cookies as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

const unauthenticated = () => new AppError(401, 'UNAUTHENTICATED', 'Please log in to continue.');

export interface AuthMiddleware {
  /** Verifies the session cookie and loads the user from the database (else 401). */
  authenticate: RequestHandler;
  /** CSRF layer 2 (ADR-014): X-CSRF-Token must equal tb_csrf and be signed for this session. */
  requireCsrf: RequestHandler;
  /** Uses the role loaded from the database by `authenticate`, never the token's claim. */
  requireRole: (role: UserRecord['role']) => RequestHandler;
}

/** Route order for protected endpoints: authenticate -> requireCsrf (unsafe methods) -> requireRole. */
export function createAuthMiddleware({
  sessions,
  csrf,
  users,
}: {
  sessions: SessionTokens;
  csrf: CsrfTokens;
  users: UsersRepository;
}): AuthMiddleware {
  return {
    async authenticate(req, _res, next) {
      const token = readCookie(req, SESSION_COOKIE);
      const session = token === undefined ? null : sessions.verify(token);
      if (!session) throw unauthenticated();
      const user = await users.findById(session.userId);
      if (!user) throw unauthenticated();
      contexts.set(req, { user, jti: session.jti, expiresAt: session.expiresAt });
      next();
    },

    requireCsrf(req, _res, next) {
      const valid = csrf.verify({
        header: req.get('X-CSRF-Token'),
        cookie: readCookie(req, CSRF_COOKIE),
        jti: currentAuth(req).jti,
      });
      if (!valid) {
        throw new AppError(403, 'CSRF_REJECTED', 'The request was rejected by CSRF protection.');
      }
      next();
    },

    requireRole: (role) => (req, _res, next) => {
      if (currentAuth(req).user.role !== role) {
        throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this.');
      }
      next();
    },
  };
}
