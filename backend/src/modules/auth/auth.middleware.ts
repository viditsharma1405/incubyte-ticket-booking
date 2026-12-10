import type { Request, RequestHandler } from 'express';
import { AppError } from '../../shared/errors/app-error.js';
import type { UserRecord, UsersRepository } from '../users/index.js';
import { SESSION_COOKIE } from './auth.cookies.js';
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

export function createAuthenticate({
  sessions,
  users,
}: {
  sessions: SessionTokens;
  users: UsersRepository;
}): RequestHandler {
  return async (req, _res, next) => {
    const token = readCookie(req, SESSION_COOKIE);
    const session = token === undefined ? null : sessions.verify(token);
    if (!session) throw unauthenticated();
    const user = await users.findById(session.userId);
    if (!user) throw unauthenticated();
    contexts.set(req, { user, jti: session.jti, expiresAt: session.expiresAt });
    next();
  };
}
