import type { Express } from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { expect } from 'vitest';
import type { UserRole } from '../../src/generated/prisma/enums.js';
import { createPasswordHasher } from '../../src/modules/auth/password-hasher.js';
import type { Database } from '../../src/shared/db/prisma.js';
import { setCookies } from './cookies.js';

const hasher = createPasswordHasher(4);
export const TEST_PASSWORD = 'correct horse battery';

/** Creates a user directly in the database (factories may set states the API forbids). */
export async function createUser(
  db: Database,
  {
    email = 'user@example.com',
    role = 'user',
    name = 'Test User',
  }: { email?: string; role?: UserRole; name?: string } = {},
) {
  return db.user.create({
    data: { email, role, name, passwordHash: await hasher.hash(TEST_PASSWORD) },
  });
}

export interface Session {
  /** Ready-made headers for an authenticated, CSRF-protected request. */
  headers: { Cookie: string; 'X-CSRF-Token': string };
  sessionToken: string;
  csrfToken: string;
}

/**
 * Logs in through the real endpoint and returns explicit headers. Supertest's cookie jar
 * would not send Secure cookies over the plain-HTTP test connection (testing-strategy 3.2).
 */
export async function loginAs(
  app: Express,
  email: string,
  password = TEST_PASSWORD,
): Promise<Session> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const cookies = setCookies(res);
  const sessionToken = cookies['tb_session']?.value ?? '';
  const csrfToken = cookies['tb_csrf']?.value ?? '';
  return {
    sessionToken,
    csrfToken,
    headers: {
      Cookie: `tb_session=${sessionToken}; tb_csrf=${csrfToken}`,
      'X-CSRF-Token': csrfToken,
    },
  };
}

/** A well-formed session JWT signed with a secret the server doesn't know. */
export function forgedSessionToken(role: UserRole = 'admin'): string {
  return jwt.sign({ role }, 'not-the-server-secret-not-the-server-secret', {
    subject: '3f0b1d9e-8a43-4c7e-9a52-1d2f6b7c8e90',
    jwtid: 'jti',
    expiresIn: 3600,
  });
}
