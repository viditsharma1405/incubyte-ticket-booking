import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createCsrfTokens } from '../../src/modules/auth/csrf-token.js';
import { createTestApp, createSettableClock, testConfig } from '../helpers/app.js';
import { createUser, loginAs } from '../helpers/auth.js';
import { setCookies } from '../helpers/cookies.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
const START = new Date('2027-01-15T10:00:00.000Z');
const clock = createSettableClock(START);
const app = createTestApp(prisma, { clock });
const { JWT_SECRET, CSRF_SECRET } = testConfig();
const csrf = createCsrfTokens(CSRF_SECRET);

const me = (cookie?: string) => {
  const req = request(app).get('/api/auth/me');
  return cookie === undefined ? req : req.set('Cookie', cookie);
};
const jtiOf = (token: string) => (jwt.decode(token) as { jti: string }).jti;
const segment = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

beforeEach(async () => {
  clock.set(START);
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/auth/me', () => {
  it('returns the logged-in user and session expiry', async () => {
    await createUser(prisma, { email: 'asha@example.com' });
    const session = await loginAs(app, 'asha@example.com');

    const res = await me(session.headers.Cookie);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      data: {
        user: { email: 'asha@example.com', role: 'user' },
        expiresAt: '2027-01-15T11:00:00.000Z',
      },
    });
    expect(res.text).not.toMatch(/passwordHash|\$2[aby]\$/);
  });

  describe('rejects with 401 UNAUTHENTICATED', () => {
    it('without a session cookie (EC-MW-01)', async () => {
      expectError(await me(), 401, 'UNAUTHENTICATED');
    });

    it('when the cookie is not a JWT (EC-MW-02)', async () => {
      expectError(await me('tb_session=not-a-jwt'), 401, 'UNAUTHENTICATED');
    });

    it('when the token is signed with another secret (EC-MW-03)', async () => {
      const user = await createUser(prisma);
      const token = jwt.sign({ role: 'user' }, 'another-secret-another-secret-123', {
        subject: user.id,
        jwtid: 'jti',
        expiresIn: 3600,
      });

      expectError(await me(`tb_session=${token}`), 401, 'UNAUTHENTICATED');
    });

    it('when the payload was changed to another user (EC-MW-03)', async () => {
      await createUser(prisma, { email: 'asha@example.com' });
      const victim = await createUser(prisma, { email: 'victim@example.com' });
      const { sessionToken } = await loginAs(app, 'asha@example.com');
      const [header, payload, signature] = sessionToken.split('.');
      const claims = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()) as object;
      const forged = [header, segment({ ...claims, sub: victim.id }), signature].join('.');

      expectError(await me(`tb_session=${forged}`), 401, 'UNAUTHENTICATED');
    });

    it('when the session has expired (EC-MW-04)', async () => {
      await createUser(prisma, { email: 'asha@example.com' });
      const session = await loginAs(app, 'asha@example.com');

      clock.advanceSeconds(3600);

      expectError(await me(session.headers.Cookie), 401, 'UNAUTHENTICATED');
    });

    it('when the user no longer exists (EC-MW-05)', async () => {
      const user = await createUser(prisma, { email: 'asha@example.com' });
      const session = await loginAs(app, 'asha@example.com');
      await prisma.user.delete({ where: { id: user.id } });

      expectError(await me(session.headers.Cookie), 401, 'UNAUTHENTICATED');
    });

    it('for an unsigned token (alg none, EC-MW-07)', async () => {
      const user = await createUser(prisma);
      const exp = START.getTime() / 1000 + 3600;
      const token = `${segment({ alg: 'none', typ: 'JWT' })}.${segment({ sub: user.id, role: 'admin', jti: 'j', exp })}.`;

      expectError(await me(`tb_session=${token}`), 401, 'UNAUTHENTICATED');
    });
  });

  it('reads the role from the database, so a promotion applies immediately (EC-MW-08)', async () => {
    const user = await createUser(prisma, { email: 'asha@example.com' });
    const session = await loginAs(app, 'asha@example.com');

    await prisma.user.update({ where: { id: user.id }, data: { role: 'admin' } });

    expect((await me(session.headers.Cookie)).body).toMatchObject({
      data: { user: { role: 'admin' } },
    });
  });

  it('reads the role from the database, so a demotion applies immediately (EC-MW-08)', async () => {
    const admin = await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
    const session = await loginAs(app, 'admin@example.com');

    await prisma.user.update({ where: { id: admin.id }, data: { role: 'user' } });

    expect((await me(session.headers.Cookie)).body).toMatchObject({
      data: { user: { role: 'user' } },
    });
  });

  it('re-issues a CSRF cookie for the session when it is missing', async () => {
    await createUser(prisma, { email: 'asha@example.com' });
    const { sessionToken } = await loginAs(app, 'asha@example.com');

    const reissued = setCookies(await me(`tb_session=${sessionToken}`))['tb_csrf'];

    const token = reissued?.value ?? '';
    expect(csrf.verify({ header: token, cookie: token, jti: jtiOf(sessionToken) })).toBe(true);
    expect(reissued?.attributes).toEqual(expect.arrayContaining(['samesite=strict', 'path=/']));
  });

  it('re-issues the CSRF cookie when it belongs to another session', async () => {
    await createUser(prisma, { email: 'asha@example.com' });
    const first = await loginAs(app, 'asha@example.com');
    const second = await loginAs(app, 'asha@example.com');

    const res = await me(`tb_session=${second.sessionToken}; tb_csrf=${first.csrfToken}`);

    const token = setCookies(res)['tb_csrf']?.value ?? '';
    expect(csrf.verify({ header: token, cookie: token, jti: jtiOf(second.sessionToken) })).toBe(
      true,
    );
  });

  it('keeps a valid CSRF cookie unchanged', async () => {
    await createUser(prisma, { email: 'asha@example.com' });
    const session = await loginAs(app, 'asha@example.com');

    const res = await me(session.headers.Cookie);

    expect(res.headers['set-cookie']).toBeUndefined();
  });
});

describe('POST /api/auth/logout', () => {
  it('returns 204 and clears both cookies with the paths they were set on', async () => {
    await createUser(prisma, { email: 'asha@example.com' });
    const session = await loginAs(app, 'asha@example.com');

    const res = await request(app).post('/api/auth/logout').set('Cookie', session.headers.Cookie);

    expect(res.status).toBe(204);
    const cookies = setCookies(res);
    expect(cookies['tb_session']).toMatchObject({ value: '' });
    expect(cookies['tb_session']?.attributes).toEqual(
      expect.arrayContaining(['max-age=0', 'path=/api', 'httponly']),
    );
    expect(cookies['tb_csrf']).toMatchObject({ value: '' });
    expect(cookies['tb_csrf']?.attributes).toEqual(expect.arrayContaining(['max-age=0', 'path=/']));
  });

  it('works without a session, so an expired session can always log out', async () => {
    const res = await request(app).post('/api/auth/logout');

    expect(res.status).toBe(204);
    expect(Object.keys(setCookies(res)).sort()).toEqual(['tb_csrf', 'tb_session']);
  });
});
