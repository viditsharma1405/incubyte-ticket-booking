import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createTestPrisma } from '../helpers/database.js';

/*
 * Serving the built frontend from the API's origin (ADR-029): FRONTEND_DIST_DIR set.
 */
const prisma = createTestPrisma();
const dist = mkdtempSync(join(tmpdir(), 'tickets-dist-'));
mkdirSync(join(dist, 'assets'));
writeFileSync(
  join(dist, 'index.html'),
  '<!doctype html><title>Event Tickets</title><div id="root"></div>',
);
writeFileSync(join(dist, 'assets', 'index-AbC123.js'), 'console.log("app");');
writeFileSync(join(dist, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
const app = createTestApp(prisma, { config: { FRONTEND_DIST_DIR: dist } });
const plain = createTestApp(prisma);

afterAll(async () => {
  rmSync(dist, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe('with FRONTEND_DIST_DIR', () => {
  it('serves the app at / without caching it, under the security headers', async () => {
    const res = await request(app).get('/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.text).toContain('<div id="root"></div>');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it.each(['/events/123', '/bookings', '/admin/analytics'])(
    'answers the client route %s with the app, so a reload works',
    async (path) => {
      const res = await request(app).get(path).set('Accept', 'text/html');

      expect(res.status).toBe(200);
      expect(res.text).toContain('<div id="root"></div>');
    },
  );

  it('serves hashed assets with a long, immutable cache', async () => {
    const res = await request(app).get('/assets/index-AbC123.js');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/javascript/);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('serves other files from the build', async () => {
    const res = await request(app).get('/favicon.svg');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^image\/svg\+xml/);
  });

  it('answers a missing asset with 404, never with the app', async () => {
    const res = await request(app).get('/assets/missing-123.js');
    expect(res.status).toBe(404);
    expect(res.text).not.toContain('<div id="root">');
  });

  it('keeps /api unchanged: an unknown API path is the JSON 404', async () => {
    const res = await request(app).get('/api/nope').set('Accept', 'text/html');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
  });

  it('only answers GET and HEAD with the app', async () => {
    expect((await request(app).post('/events/123')).status).toBe(404);
    expect((await request(app).head('/events/123')).status).toBe(200);
  });
});

describe('without FRONTEND_DIST_DIR (development, tests)', () => {
  it('serves no app: / is the JSON 404 as before', async () => {
    const res = await request(plain).get('/');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
  });
});
