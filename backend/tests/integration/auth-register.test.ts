import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { detailFields, expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
const app = createTestApp(prisma);

const valid = { name: 'Asha Rao', email: 'asha@example.com', password: 'correct horse battery' };
const register = (body: unknown) =>
  request(app)
    .post('/api/auth/register')
    .send(body as object);

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /api/auth/register', () => {
  it('creates a user and returns it without any password data (EC-AUTH-01)', async () => {
    const res = await register(valid);

    expect(res.status).toBe(201);
    const { user } = (res.body as { data: { user: Record<string, unknown> } }).data;
    expect(Object.keys(user).sort()).toEqual(['createdAt', 'email', 'id', 'name', 'role']);
    expect(user).toMatchObject({ name: 'Asha Rao', email: 'asha@example.com', role: 'user' });
    expect(res.text).not.toMatch(/password|\$2[aby]\$/i);
  });

  it('sets no cookies: registration does not log the user in', async () => {
    const res = await register(valid);

    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('stores a bcrypt hash, never the password', async () => {
    await register(valid);

    const stored = await prisma.user.findUniqueOrThrow({ where: { email: valid.email } });
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(stored.passwordHash).not.toContain(valid.password);
  });

  it('trims the name and normalises the email to lowercase', async () => {
    const res = await register({ ...valid, name: '  Asha Rao  ', email: '  Asha@Example.COM ' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      data: { user: { name: 'Asha Rao', email: 'asha@example.com' } },
    });
  });

  it.each([
    ['role "admin"', { role: 'admin' }],
    ['role "ADMIN"', { role: 'ADMIN' }],
    ['isAdmin true', { isAdmin: true }],
  ])(
    'always creates a normal user, ignoring %s in the payload (EC-AUTH-07)',
    async (_case, extra) => {
      const res = await register({ ...valid, ...extra });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ data: { user: { role: 'user' } } });
      const stored = await prisma.user.findUniqueOrThrow({ where: { email: valid.email } });
      expect(stored.role).toBe('user');
    },
  );

  it('rejects an email that is already registered (EC-AUTH-02)', async () => {
    await register(valid);

    const res = await register({ ...valid, name: 'Someone Else' });

    expectError(res, 409, 'EMAIL_TAKEN');
    await expect(prisma.user.count()).resolves.toBe(1);
  });

  it('treats the same email with different case and spaces as taken (EC-AUTH-03)', async () => {
    await register(valid);

    const res = await register({ ...valid, email: ' ASHA@example.com ' });

    expectError(res, 409, 'EMAIL_TAKEN');
  });

  it('creates exactly one user when the same email registers twice at the same time', async () => {
    const results = await Promise.all([register(valid), register(valid)]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    await expect(prisma.user.count()).resolves.toBe(1);
  });

  it('lists every missing field (EC-AUTH-04)', async () => {
    const error = expectError(await register({}), 400, 'VALIDATION_ERROR');

    expect(detailFields(error)).toEqual(['email', 'name', 'password']);
  });

  it.each([
    ['an invalid email', { email: 'not-an-email' }, 'email'],
    ['an email longer than 254 characters', { email: `${'a'.repeat(245)}@example.com` }, 'email'],
    ['a non-string email', { email: 42 }, 'email'],
    ['a blank name', { name: '   ' }, 'name'],
    ['a name longer than 100 characters', { name: 'a'.repeat(101) }, 'name'],
    ['a password shorter than 8 characters', { password: 'short12' }, 'password'],
    ['a password longer than 72 bytes', { password: 'a'.repeat(73) }, 'password'],
    ['a 37-character password that is 74 bytes in UTF-8', { password: 'é'.repeat(37) }, 'password'],
  ])('rejects %s (EC-AUTH-05/06)', async (_case, change, field) => {
    const error = expectError(await register({ ...valid, ...change }), 400, 'VALIDATION_ERROR');

    expect(detailFields(error)).toEqual([field]);
    await expect(prisma.user.count()).resolves.toBe(0);
  });

  it.each([
    ['an 8-character password', 'abcd1234'],
    ['a 72-byte password', 'a'.repeat(72)],
  ])('accepts %s', async (_case, password) => {
    expect((await register({ ...valid, password })).status).toBe(201);
  });

  it('rejects a JSON array body', async () => {
    expectError(await register([valid]), 400, 'VALIDATION_ERROR');
  });

  it('rejects a request without a JSON body', async () => {
    expectError(await request(app).post('/api/auth/register'), 400, 'VALIDATION_ERROR');
  });

  it('rejects malformed JSON with 400, not 500 (EC-AUTH-09)', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"email": ');

    expectError(res, 400, 'INVALID_JSON');
  });
});
