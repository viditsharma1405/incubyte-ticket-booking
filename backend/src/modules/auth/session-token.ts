import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { UserRole } from '../../generated/prisma/enums.js';
import type { Clock } from '../../shared/clock/clock.js';

export const SESSION_TTL_SECONDS = 60 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface IssuedSession {
  token: string;
  jti: string;
  expiresAt: Date;
}

export interface VerifiedSession {
  userId: string;
  jti: string;
  expiresAt: Date;
}

export interface SessionTokens {
  issue(claims: { userId: string; role: UserRole }): IssuedSession;
  /** Null for anything that is not a valid, unexpired session token of this server. */
  verify(token: string): VerifiedSession | null;
}

/**
 * Session JWTs (ADR-007): HS256 only, one hour, time taken from the injected clock.
 * `role` is informational; authorization always uses the role loaded from the database.
 */
export function createSessionTokens({
  secret,
  clock,
}: {
  secret: string;
  clock: Clock;
}): SessionTokens {
  const nowInSeconds = () => Math.floor(clock.now().getTime() / 1000);

  return {
    issue({ userId, role }) {
      const jti = randomUUID();
      const iat = nowInSeconds();
      const token = jwt.sign({ role, iat }, secret, {
        algorithm: 'HS256',
        subject: userId,
        jwtid: jti,
        expiresIn: SESSION_TTL_SECONDS,
      });
      return { token, jti, expiresAt: new Date((iat + SESSION_TTL_SECONDS) * 1000) };
    },

    verify(token) {
      let payload: string | jwt.JwtPayload;
      try {
        payload = jwt.verify(token, secret, {
          algorithms: ['HS256'],
          clockTimestamp: nowInSeconds(),
        });
      } catch {
        return null;
      }
      if (typeof payload === 'string') return null;
      const { sub, jti, exp } = payload;
      if (!sub || !UUID.test(sub) || !jti || exp === undefined) return null;
      return { userId: sub, jti, expiresAt: new Date(exp * 1000) };
    },
  };
}
