import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { TEST_PASSWORD } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
const credentials = { email: 'asha@example.com', password: 'wrong password!' };

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('auth rate limit (EC-AUTH-13)', () => {
  // A fresh app per test gets a fresh in-memory counter.
  const authLimitedApp = () => createTestApp(prisma, { config: { AUTH_RATE_LIMIT_MAX: '3' } });

  it('answers 429 RATE_LIMITED once an IP exceeds the login limit', async () => {
    const app = authLimitedApp();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      expect((await request(app).post('/api/auth/login').send(credentials)).status).toBe(401);
    }

    const res = await request(app).post('/api/auth/login').send(credentials);

    expectError(res, 429, 'RATE_LIMITED');
    expect(res.headers['retry-after']).toBeDefined();
  });

  it('counts registration and login together', async () => {
    const app = authLimitedApp();
    const user = { name: 'Asha Rao', email: 'asha@example.com', password: TEST_PASSWORD };
    await request(app).post('/api/auth/register').send(user);
    await request(app)
      .post('/api/auth/register')
      .send({ ...user, email: 'b@example.com' });
    await request(app).post('/api/auth/login').send(credentials);

    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...user, email: 'c@example.com' });

    expectError(res, 429, 'RATE_LIMITED');
    await expect(prisma.user.count()).resolves.toBe(2);
  });

  it('uses a one-minute window and announces the policy', async () => {
    const res = await request(authLimitedApp()).post('/api/auth/login').send(credentials);

    // Both the API policy and the auth policy apply, so both are listed.
    expect(res.headers['ratelimit-policy']).toMatch(/q=3; w=60\b/);
  });

  it('does not limit logout, current-user or health requests', async () => {
    const app = authLimitedApp();
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await request(app).post('/api/auth/login').send(credentials);
    }

    expect((await request(app).post('/api/auth/logout')).status).toBe(204);
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});

describe('API rate limit', () => {
  it('answers 429 once an IP exceeds the limit for the whole API', async () => {
    const app = createTestApp(prisma, { config: { API_RATE_LIMIT_MAX: '5' } });
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect((await request(app).get('/api/health')).status).toBe(200);
    }

    expectError(await request(app).get('/api/health'), 429, 'RATE_LIMITED');
  });
});
