import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createPrismaClient } from '../../src/shared/db/prisma.js';
import { createTestApp } from '../helpers/app.js';
import { createTestPrisma } from '../helpers/database.js';

interface ErrorBody {
  error: { code: string; message: string };
}

const prisma = createTestPrisma();
const app = createTestApp(prisma);

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/health', () => {
  it('returns 200 and status ok when the database is reachable', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: 'ok' } });
  });

  it('returns 503 SERVICE_UNAVAILABLE when the database is unreachable', async () => {
    // Port 1 on localhost refuses connections immediately.
    const unreachable = createPrismaClient('postgresql://nobody:nothing@127.0.0.1:1/nowhere_test');
    const brokenApp = createTestApp(unreachable);

    const res = await request(brokenApp).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: { code: 'SERVICE_UNAVAILABLE', message: 'The database is unavailable.' },
    });
    await unreachable.$disconnect();
  });
});

describe('HTTP conventions', () => {
  it('returns the error envelope with 404 ROUTE_NOT_FOUND for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'ROUTE_NOT_FOUND', message: 'Route GET /api/does-not-exist not found.' },
    });
  });

  it('returns 400 INVALID_JSON for a malformed JSON body', async () => {
    const res = await request(app)
      .post('/api/anything')
      .set('Content-Type', 'application/json')
      .send('{"tickets": ');

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('INVALID_JSON');
  });

  it('returns 413 PAYLOAD_TOO_LARGE for a body over 10 kb', async () => {
    const res = await request(app)
      .post('/api/anything')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ padding: 'x'.repeat(11 * 1024) }));

    expect(res.status).toBe(413);
    expect((res.body as ErrorBody).error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app).get('/api/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  describe('request correlation ids', () => {
    it('gives every response a generated X-Request-Id', async () => {
      const first = await request(app).get('/api/health');
      const second = await request(app).get('/api/nowhere');

      expect(first.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
      expect(second.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
      expect(first.headers['x-request-id']).not.toBe(second.headers['x-request-id']);
    });

    it('keeps a well-formed id sent by a proxy or client', async () => {
      const res = await request(app).get('/api/health').set('X-Request-Id', 'edge-7f3a.42_x');

      expect(res.headers['x-request-id']).toBe('edge-7f3a.42_x');
    });

    it.each([
      ['too long', 'a'.repeat(65)],
      ['with spaces or log-injection characters', 'abc def"}{'],
    ])('replaces an id that is %s', async (_case, id) => {
      const res = await request(app).get('/api/health').set('X-Request-Id', id);

      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    });
  });

  it('sends no CORS headers (same-origin deployment, ADR-014)', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('authentication while the database is unavailable (EC-AUTH-14)', () => {
  const unreachable = createPrismaClient('postgresql://nobody:nothing@127.0.0.1:1/nowhere_test');
  const brokenApp = createTestApp(unreachable);

  afterAll(async () => {
    await unreachable.$disconnect();
  });

  it.each([
    ['login', '/api/auth/login', { email: 'asha@example.com', password: 'whatever-password' }],
    [
      'registration',
      '/api/auth/register',
      { name: 'Asha', email: 'asha@example.com', password: 'whatever-password' },
    ],
  ])('answers %s with a generic 500 that reveals no internals', async (_case, path, body) => {
    const res = await request(brokenApp).post(path).send(body);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
    });
    expect(res.text).not.toMatch(/prisma|ECONNREFUSED|stack|at /i);
  });
});
