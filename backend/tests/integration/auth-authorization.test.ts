import cookieParser from 'cookie-parser';
import express, { type RequestHandler } from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createAuthMiddleware,
  createCsrfTokens,
  createSessionTokens,
} from '../../src/modules/auth/index.js';
import { createUsersRepository } from '../../src/modules/users/index.js';
import { createErrorHandler } from '../../src/shared/http/error-handler.js';
import { createSettableClock, createTestApp, testConfig } from '../helpers/app.js';
import { createUser, loginAs } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase, silentLogger } from '../helpers/database.js';
import { expectError } from '../helpers/http.js';

/*
 * No admin endpoints exist until the events phase, so the real middleware is mounted on
 * probe routes. Sessions come from the real login endpoint with the same secrets and clock.
 */
const prisma = createTestPrisma();
const clock = createSettableClock(new Date('2027-01-15T10:00:00.000Z'));
const app = createTestApp(prisma, { clock });
const config = testConfig();
const { authenticate, requireCsrf, requireRole } = createAuthMiddleware({
  sessions: createSessionTokens({ secret: config.JWT_SECRET, clock }),
  csrf: createCsrfTokens(config.CSRF_SECRET),
  users: createUsersRepository(prisma),
});

let changes = 0;
const change: RequestHandler = (_req, res) => {
  changes += 1;
  res.json({ data: { ok: true } });
};

const probe = express();
probe.use(cookieParser());
probe.get('/admin-page', authenticate, requireRole('admin'), change);
probe.post('/admin-action', authenticate, requireCsrf, requireRole('admin'), change);
probe.post('/user-action', authenticate, requireCsrf, change);
// A programming mistake: requireRole without authenticate must fail closed.
probe.get('/misconfigured', requireRole('admin'), change);
probe.use(createErrorHandler(silentLogger));

beforeEach(async () => {
  changes = 0;
  clock.set(new Date('2027-01-15T10:00:00.000Z'));
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'user@example.com', role: 'user' });
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('requireRole("admin") (EC-MW-06)', () => {
  it('rejects a request without a session with 401', async () => {
    expectError(await request(probe).get('/admin-page'), 401, 'UNAUTHENTICATED');
  });

  it('rejects an invalid session token with 401', async () => {
    const res = await request(probe).get('/admin-page').set('Cookie', 'tb_session=abc.def.ghi');

    expectError(res, 401, 'UNAUTHENTICATED');
  });

  it('rejects an expired admin session with 401', async () => {
    const admin = await loginAs(app, 'admin@example.com');
    clock.advanceSeconds(3600);

    expectError(await request(probe).get('/admin-page').set(admin.headers), 401, 'UNAUTHENTICATED');
  });

  it('rejects a normal user with 403 FORBIDDEN', async () => {
    const user = await loginAs(app, 'user@example.com');

    expectError(await request(probe).get('/admin-page').set(user.headers), 403, 'FORBIDDEN');
  });

  it('allows an admin', async () => {
    const admin = await loginAs(app, 'admin@example.com');

    expect((await request(probe).get('/admin-page').set(admin.headers)).status).toBe(200);
  });

  it('rejects an admin who was demoted after logging in, immediately (EC-MW-08)', async () => {
    const admin = await loginAs(app, 'admin@example.com');
    await prisma.user.update({ where: { email: 'admin@example.com' }, data: { role: 'user' } });

    expectError(await request(probe).get('/admin-page').set(admin.headers), 403, 'FORBIDDEN');
  });

  it('allows a user who was promoted after logging in, immediately', async () => {
    const user = await loginAs(app, 'user@example.com');
    await prisma.user.update({ where: { email: 'user@example.com' }, data: { role: 'admin' } });

    expect((await request(probe).get('/admin-page').set(user.headers)).status).toBe(200);
  });
});

describe('requireCsrf (ADR-014, EC-MW-09)', () => {
  it('allows a request whose X-CSRF-Token matches the session', async () => {
    const user = await loginAs(app, 'user@example.com');

    expect((await request(probe).post('/user-action').set(user.headers)).status).toBe(200);
    expect(changes).toBe(1);
  });

  it('rejects a request without X-CSRF-Token', async () => {
    const user = await loginAs(app, 'user@example.com');

    const res = await request(probe).post('/user-action').set('Cookie', user.headers.Cookie);

    expectError(res, 403, 'CSRF_REJECTED');
    expect(changes).toBe(0);
  });

  it('rejects a header that differs from the tb_csrf cookie', async () => {
    const user = await loginAs(app, 'user@example.com');
    const other = await loginAs(app, 'user@example.com');

    const res = await request(probe)
      .post('/user-action')
      .set({ ...user.headers, 'X-CSRF-Token': other.csrfToken });

    expectError(res, 403, 'CSRF_REJECTED');
    expect(changes).toBe(0);
  });

  it('rejects a token from another session even when cookie and header agree (cookie tossing)', async () => {
    const victim = await loginAs(app, 'user@example.com');
    const attacker = await loginAs(app, 'admin@example.com');

    const res = await request(probe)
      .post('/user-action')
      .set({
        Cookie: `tb_session=${victim.sessionToken}; tb_csrf=${attacker.csrfToken}`,
        'X-CSRF-Token': attacker.csrfToken,
      });

    expectError(res, 403, 'CSRF_REJECTED');
    expect(changes).toBe(0);
  });

  it('rejects a forged token', async () => {
    const user = await loginAs(app, 'user@example.com');
    const forged = `${'A'.repeat(43)}.${'B'.repeat(43)}`;

    const res = await request(probe)
      .post('/user-action')
      .set({
        Cookie: `tb_session=${user.sessionToken}; tb_csrf=${forged}`,
        'X-CSRF-Token': forged,
      });

    expectError(res, 403, 'CSRF_REJECTED');
  });

  it('rejects a header without the tb_csrf cookie', async () => {
    const user = await loginAs(app, 'user@example.com');

    const res = await request(probe)
      .post('/user-action')
      .set({ Cookie: `tb_session=${user.sessionToken}`, 'X-CSRF-Token': user.csrfToken });

    expectError(res, 403, 'CSRF_REJECTED');
  });
});

describe('order of checks (api-design 1.2): session, then CSRF, then role', () => {
  it('reports a missing session before a missing CSRF token', async () => {
    expectError(await request(probe).post('/admin-action'), 401, 'UNAUTHENTICATED');
  });

  it('reports a missing CSRF token before the role', async () => {
    const user = await loginAs(app, 'user@example.com');

    const res = await request(probe).post('/admin-action').set('Cookie', user.headers.Cookie);

    expectError(res, 403, 'CSRF_REJECTED');
  });

  it('reports the role last', async () => {
    const user = await loginAs(app, 'user@example.com');

    expectError(await request(probe).post('/admin-action').set(user.headers), 403, 'FORBIDDEN');
    expect(changes).toBe(0);
  });

  it('lets an admin with a valid CSRF token through', async () => {
    const admin = await loginAs(app, 'admin@example.com');

    expect((await request(probe).post('/admin-action').set(admin.headers)).status).toBe(200);
    expect(changes).toBe(1);
  });
});

describe('misconfigured route', () => {
  it('fails closed with a generic 500 when requireRole runs without authenticate', async () => {
    const admin = await loginAs(app, 'admin@example.com');

    const res = await request(probe).get('/misconfigured').set(admin.headers);

    expectError(res, 500, 'INTERNAL_ERROR');
    expect(changes).toBe(0);
  });
});
