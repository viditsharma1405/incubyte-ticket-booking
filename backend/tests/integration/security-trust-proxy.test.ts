import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createTestPrisma } from '../helpers/database.js';
import { expectError } from '../helpers/http.js';

/*
 * ISS-06: the per-IP rate limit uses req.ip. X-Forwarded-For may change req.ip only when the
 * request arrives from a proxy named in TRUST_PROXY; otherwise a client could pick a new
 * "address" for every request and never be limited. Supertest connects from loopback.
 */
const prisma = createTestPrisma();
const credentials = { email: 'nobody@example.com', password: 'wrong password!' };

afterAll(async () => {
  await prisma.$disconnect();
});

const appWith = (trustProxy?: string) =>
  createTestApp(prisma, {
    config: {
      AUTH_RATE_LIMIT_MAX: '2',
      ...(trustProxy === undefined ? {} : { TRUST_PROXY: trustProxy }),
    },
  });

const login = (app: ReturnType<typeof appWith>, forwardedFor: string) =>
  request(app).post('/api/auth/login').set('X-Forwarded-For', forwardedFor).send(credentials);

describe('without TRUST_PROXY (default: trust nobody)', () => {
  it('ignores X-Forwarded-For, so a client cannot escape the limit by faking addresses', async () => {
    const app = appWith();
    expect((await login(app, '203.0.113.1')).status).toBe(401);
    expect((await login(app, '203.0.113.2')).status).toBe(401);

    expectError(await login(app, '203.0.113.3'), 429, 'RATE_LIMITED');
  });
});

describe('with a proxy that is not the one connecting', () => {
  it('still ignores X-Forwarded-For from the untrusted peer', async () => {
    const app = appWith('10.9.9.9');
    await login(app, '203.0.113.1');
    await login(app, '203.0.113.2');

    expectError(await login(app, '203.0.113.3'), 429, 'RATE_LIMITED');
  });
});

describe.each([
  ['the named loopback range', 'loopback'],
  ['the exact proxy addresses', '127.0.0.1,::1,::ffff:127.0.0.1'],
  ['one trusted hop', '1'],
])('with %s trusted', (_case, trustProxy) => {
  it('limits each forwarded client separately', async () => {
    const app = appWith(trustProxy);
    expect((await login(app, '203.0.113.1')).status).toBe(401);
    expect((await login(app, '203.0.113.1')).status).toBe(401);

    expect((await login(app, '198.51.100.7')).status).toBe(401);
    expectError(await login(app, '203.0.113.1'), 429, 'RATE_LIMITED');
  });
});
