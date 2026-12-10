import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { TEST_ORIGIN, createTestApp } from '../helpers/app.js';
import { TEST_PASSWORD, createUser } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
const app = createTestApp(prisma);
const newUser = { name: 'Asha Rao', email: 'asha@example.com', password: TEST_PASSWORD };

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Origin check on state-changing requests (ADR-014, EC-MW-10)', () => {
  it.each([
    ['another site', 'https://evil.example'],
    ['another port', 'http://localhost:5174'],
    ['another scheme', 'https://localhost:5173'],
    ['a trailing slash', `${TEST_ORIGIN}/`],
    ['an opaque origin', 'null'],
  ])('rejects registration from %s without creating the user', async (_case, origin) => {
    const res = await request(app).post('/api/auth/register').set('Origin', origin).send(newUser);

    expectError(res, 403, 'CSRF_REJECTED');
    await expect(prisma.user.count()).resolves.toBe(0);
  });

  it('rejects a cross-site login and sets no cookies (login CSRF)', async () => {
    await createUser(prisma, { email: 'asha@example.com' });

    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: 'asha@example.com', password: TEST_PASSWORD });

    expectError(res, 403, 'CSRF_REJECTED');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('rejects a cross-site logout and leaves the cookies alone', async () => {
    const res = await request(app).post('/api/auth/logout').set('Origin', 'https://evil.example');

    expectError(res, 403, 'CSRF_REJECTED');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it.each(['PUT', 'PATCH', 'DELETE'] as const)(
    'checks %s requests before routing',
    async (method) => {
      const res = await request(app)
        [method.toLowerCase() as 'put' | 'patch' | 'delete']('/api/anything')
        .set('Origin', 'https://evil.example');

      expectError(res, 403, 'CSRF_REJECTED');
    },
  );

  it('accepts requests from the configured frontend origin', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send(newUser);

    expect(res.status).toBe(201);
  });

  it('accepts requests without an Origin header (non-browser clients such as curl)', async () => {
    const res = await request(app).post('/api/auth/register').send(newUser);

    expect(res.status).toBe(201);
  });

  it('does not check safe methods: GET never changes state', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example');

    expect(res.status).toBe(200);
  });
});
