import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../helpers/auth.js';
import { createTestApp } from '../helpers/app.js';
import { setCookies } from '../helpers/cookies.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { expectError } from '../helpers/http.js';

/*
 * One-click demo admin login (ADR-030): only with DEMO_ADMIN_LOGIN=true, only into the
 * admin account named by DEMO_ADMIN_EMAIL, and no password ever reaches the browser.
 */
interface LoginBody {
  data: { user: { email: string; role: string; name: string } };
}

const prisma = createTestPrisma();
const DEMO = 'demo-admin@example.com';
const enabled = createTestApp(prisma, {
  config: { DEMO_ADMIN_LOGIN: 'true', DEMO_ADMIN_EMAIL: DEMO },
});
const disabled = createTestApp(prisma);

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/auth/demo', () => {
  it('tells the login page the demo admin button is available', async () => {
    const res = await request(enabled).get('/api/auth/demo');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { adminLogin: true } });
  });

  it('says it is not available when the switch is off (the default)', async () => {
    const res = await request(disabled).get('/api/auth/demo');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { adminLogin: false } });
  });
});

describe('POST /api/auth/demo-admin', () => {
  it('logs in as the demo admin with no credentials, like a normal login', async () => {
    await createUser(prisma, { email: DEMO, role: 'admin', name: 'Demo Admin' });

    const res = await request(enabled).post('/api/auth/demo-admin').send({});

    expect(res.status).toBe(200);
    expect((res.body as LoginBody).data.user).toMatchObject({
      email: DEMO,
      role: 'admin',
      name: 'Demo Admin',
    });
    const cookies = setCookies(res);
    expect(cookies['tb_session']?.attributes).toContain('httponly');
    expect(cookies['tb_csrf']?.value).toBeTruthy();
    expect(res.text).not.toContain(cookies['tb_session']?.value);

    const session = cookies['tb_session']!.value;
    const csrf = cookies['tb_csrf']!.value;
    const created = await request(enabled)
      .post('/api/events')
      .set({ Cookie: `tb_session=${session}; tb_csrf=${csrf}`, 'X-CSRF-Token': csrf })
      .send({
        name: 'Demo Night',
        category: 'concert',
        startsAt: '2030-01-01T18:00:00.000Z',
        ticketPrice: '100.00',
        seatsAvailable: 10,
        newVenue: { name: 'Demo Hall', city: 'Pune' },
      });
    expect(created.status).toBe(201);
  });

  it('is a 404 when the switch is off, even if the demo account exists', async () => {
    await createUser(prisma, { email: DEMO, role: 'admin' });

    const res = await request(disabled).post('/api/auth/demo-admin').send({});

    expectError(res, 404, 'ROUTE_NOT_FOUND');
    expect(setCookies(res)['tb_session']).toBeUndefined();
  });

  it('refuses when the demo account is missing', async () => {
    const res = await request(enabled).post('/api/auth/demo-admin').send({});

    expectError(res, 503, 'DEMO_UNAVAILABLE');
    expect(setCookies(res)['tb_session']).toBeUndefined();
  });

  it('never logs in to a customer account that happens to use the demo email', async () => {
    await createUser(prisma, { email: DEMO, role: 'user' });

    const res = await request(enabled).post('/api/auth/demo-admin').send({});

    expectError(res, 503, 'DEMO_UNAVAILABLE');
    expect(setCookies(res)['tb_session']).toBeUndefined();
  });

  it('ignores anything in the body: the account is fixed by the server', async () => {
    await createUser(prisma, { email: DEMO, role: 'admin' });
    await createUser(prisma, { email: 'other-admin@example.com', role: 'admin' });

    const res = await request(enabled)
      .post('/api/auth/demo-admin')
      .send({ email: 'other-admin@example.com' });

    expect(res.status).toBe(200);
    expect((res.body as LoginBody).data.user.email).toBe(DEMO);
  });

  it('is refused from another website', async () => {
    await createUser(prisma, { email: DEMO, role: 'admin' });
    const res = await request(enabled)
      .post('/api/auth/demo-admin')
      .set('Origin', 'https://evil.example.com')
      .send({});
    expect(res.status).toBe(403);
  });
});
