import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createCsrfTokens } from '../../src/modules/auth/csrf-token.js';
import { createTestApp, createSettableClock, testConfig } from '../helpers/app.js';
import { setCookies } from '../helpers/cookies.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { detailFields, expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
const clock = createSettableClock(new Date('2027-01-15T10:00:00.000Z'));
const app = createTestApp(prisma, { clock });
const csrf = createCsrfTokens(testConfig().CSRF_SECRET);

const credentials = { email: 'asha@example.com', password: 'correct horse battery' };
const login = (body: unknown, target = app) =>
  request(target)
    .post('/api/auth/login')
    .send(body as object);

beforeEach(async () => {
  await resetDatabase(prisma);
  await request(app)
    .post('/api/auth/register')
    .send({ name: 'Asha Rao', ...credentials });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /api/auth/login', () => {
  it('returns the user and the session expiry, but never the token (EC-AUTH-10)', async () => {
    const res = await login(credentials);

    expect(res.status).toBe(200);
    const { data } = res.body as { data: Record<string, unknown> };
    expect(Object.keys(data).sort()).toEqual(['expiresAt', 'user']);
    expect(data).toMatchObject({
      user: { email: 'asha@example.com', role: 'user' },
      expiresAt: '2027-01-15T11:00:00.000Z',
    });
    expect(res.text).not.toContain(setCookies(res)['tb_session']?.value);
  });

  it('sets the session JWT only in an HttpOnly, Secure, SameSite=Strict cookie on /api (ADR-007)', async () => {
    const session = setCookies(await login(credentials))['tb_session'];

    expect(session?.attributes).toEqual(
      expect.arrayContaining([
        'httponly',
        'secure',
        'samesite=strict',
        'path=/api',
        'max-age=3600',
      ]),
    );
  });

  it('sets a JavaScript-readable CSRF cookie bound to the session (ADR-014)', async () => {
    const cookies = setCookies(await login(credentials));
    const csrfCookie = cookies['tb_csrf'];
    const { jti } = jwt.decode(cookies['tb_session']?.value ?? '') as { jti: string };

    expect(csrfCookie?.attributes).toEqual(
      expect.arrayContaining(['secure', 'samesite=strict', 'path=/', 'max-age=3600']),
    );
    expect(csrfCookie?.attributes).not.toContain('httponly');
    const token = csrfCookie?.value ?? '';
    expect(csrf.verify({ header: token, cookie: token, jti })).toBe(true);
  });

  it('identifies the logged-in user in the session token', async () => {
    const res = await login(credentials);
    const stored = await prisma.user.findUniqueOrThrow({ where: { email: credentials.email } });

    const payload = jwt.decode(setCookies(res)['tb_session']?.value ?? '') as { sub: string };
    expect(payload.sub).toBe(stored.id);
  });

  it('accepts the email in any case and with surrounding spaces', async () => {
    const res = await login({ ...credentials, email: '  ASHA@Example.com ' });

    expect(res.status).toBe(200);
  });

  it('omits the Secure attribute when COOKIE_SECURE=false (local http development)', async () => {
    const insecureApp = createTestApp(prisma, { clock, config: { COOKIE_SECURE: 'false' } });

    const cookies = setCookies(await login(credentials, insecureApp));

    expect(cookies['tb_session']?.attributes).not.toContain('secure');
    expect(cookies['tb_csrf']?.attributes).not.toContain('secure');
  });

  it('returns the admin role for an admin', async () => {
    await prisma.user.update({ where: { email: credentials.email }, data: { role: 'admin' } });

    const res = await login(credentials);

    expect(res.body).toMatchObject({ data: { user: { role: 'admin' } } });
  });

  it('rejects a wrong password with 401 and sets no cookies (EC-AUTH-11)', async () => {
    const res = await login({ ...credentials, password: 'wrong password!' });

    expectError(res, 401, 'INVALID_CREDENTIALS');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('answers an unknown email exactly like a wrong password (EC-AUTH-12)', async () => {
    const wrongPassword = await login({ ...credentials, password: 'wrong password!' });
    const unknownEmail = await login({ ...credentials, email: 'nobody@example.com' });

    expectError(unknownEmail, 401, 'INVALID_CREDENTIALS');
    expect(unknownEmail.body).toEqual(wrongPassword.body);
    expect(unknownEmail.headers['set-cookie']).toBeUndefined();
  });

  it('lists missing credentials', async () => {
    const error = expectError(await login({}), 400, 'VALIDATION_ERROR');

    expect(detailFields(error)).toEqual(['email', 'password']);
  });

  it.each([
    ['an empty password', { password: '' }, 'password'],
    ['a password longer than 72 bytes', { password: 'a'.repeat(73) }, 'password'],
    ['an invalid email', { email: 'asha' }, 'email'],
    ['a non-string password', { password: 12345678 }, 'password'],
  ])('rejects %s with 400', async (_case, change, field) => {
    const error = expectError(await login({ ...credentials, ...change }), 400, 'VALIDATION_ERROR');

    expect(detailFields(error)).toEqual([field]);
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');

    expectError(res, 400, 'INVALID_JSON');
  });
});
