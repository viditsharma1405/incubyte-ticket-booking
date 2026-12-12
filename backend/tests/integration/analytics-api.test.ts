import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ANALYTICS_NOW, seedBookingFixture } from '../helpers/analytics.js';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { detailFields, expectError } from '../helpers/http.js';

/** Admin analytics (ADR-026): authorization, query validation, defaults, filters, read-only. */
const prisma = createTestPrisma();
const app = createTestApp(prisma, {
  clock: { now: () => ANALYTICS_NOW },
  config: { ANALYTICS_MAX_RANGE_DAYS: '366' },
});

const ENDPOINTS = ['overview', 'events', 'trends', 'waitlist'] as const;
const get = (endpoint: string, query: Record<string, string> = {}, session?: Session) => {
  const req = request(app).get(`/api/admin/analytics/${endpoint}`).query(query);
  return session ? req.set(session.headers) : req;
};

let admin: Session;
let user: Session;
let fixture: Awaited<ReturnType<typeof seedBookingFixture>>;

beforeEach(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  await createUser(prisma, { email: 'user@example.com' });
  admin = await loginAs(app, 'admin@example.com');
  user = await loginAs(app, 'user@example.com');
  fixture = await seedBookingFixture(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('authorization (EC-AN-01)', () => {
  it.each(ENDPOINTS)(
    '%s: 401 without a session, 403 for a customer, 200 for an admin',
    async (endpoint) => {
      expectError(await get(endpoint), 401, 'UNAUTHENTICATED');
      expectError(await get(endpoint, {}, user), 403, 'FORBIDDEN');
      const res = await get(endpoint, {}, admin);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toHaveProperty('data.range');
    },
  );
});

describe('date range', () => {
  it.each(ENDPOINTS)(
    '%s: defaults to the last 30 India days including today (EC-AN-02)',
    async (endpoint) => {
      const res = await get(endpoint, {}, admin);
      expect((res.body as { data: { range: unknown } }).data.range).toEqual({
        from: '2026-11-21',
        to: '2026-12-20',
        timeZone: 'Asia/Kolkata',
      });
    },
  );

  it('counts the default range: every fixture booking made since 21 Nov (India)', async () => {
    const res = await get('overview', {}, admin);
    // #1-#7; #8 was booked on 1 Nov.
    expect(res.body).toHaveProperty('data.bookingsMade.bookings', 7);
  });

  it.each([
    [{ from: '2026-02-30' }, 'from'],
    [{ to: '12/01/2026' }, 'to'],
    [{ from: '2026-12-1' }, 'from'],
    [{ from: '2026-12-01T00:00:00Z' }, 'from'],
    [{ from: '2026-12-02', to: '2026-12-01' }, 'to'],
    [{ from: '2025-12-01', to: '2026-12-01' }, 'from'], // 366 days is the limit; this is 366 + 1
    [{ eventId: 'not-a-uuid' }, 'eventId'],
    [{ venueId: '123' }, 'venueId'],
  ])('rejects %o with 400 VALIDATION_ERROR on %s (EC-AN-06, EC-AN-07)', async (query, field) => {
    for (const endpoint of ENDPOINTS) {
      const error = expectError(await get(endpoint, query, admin), 400, 'VALIDATION_ERROR');
      expect(detailFields(error)).toEqual([field]);
    }
  });

  it('accepts a range of exactly the maximum length', async () => {
    const res = await get('overview', { from: '2025-12-02', to: '2026-12-02' }, admin);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('honours a lower ANALYTICS_MAX_RANGE_DAYS', async () => {
    const short = createTestApp(prisma, {
      clock: { now: () => ANALYTICS_NOW },
      config: { ANALYTICS_MAX_RANGE_DAYS: '7' },
    });
    const ok = await request(short)
      .get('/api/admin/analytics/overview')
      .query({ from: '2026-12-01', to: '2026-12-07' })
      .set(admin.headers);
    expect(ok.status).toBe(200);
    const error = expectError(
      await request(short)
        .get('/api/admin/analytics/overview')
        .query({ from: '2026-12-01', to: '2026-12-08' })
        .set(admin.headers),
      400,
      'VALIDATION_ERROR',
    );
    expect(error.details).toEqual([{ field: 'from', message: 'the range must be at most 7 days' }]);
  });

  it('rejects an unknown granularity on trends only', async () => {
    const error = expectError(
      await get('trends', { granularity: 'year' }, admin),
      400,
      'VALIDATION_ERROR',
    );
    expect(detailFields(error)).toEqual(['granularity']);
  });
});

describe('filters', () => {
  it('returns zeros and empty lists for a well-formed but unknown id (AMB-43)', async () => {
    const unknown = '00000000-0000-4000-8000-000000000000';
    const range = { from: '2026-12-01', to: '2026-12-10' };
    for (const filter of [{ eventId: unknown }, { venueId: unknown }] as Record<string, string>[]) {
      const overview = await get('overview', { ...range, ...filter }, admin);
      expect(overview.status).toBe(200);
      expect(overview.body).toHaveProperty('data.bookingsMade.bookings', 0);
      const events = await get('events', { ...range, ...filter }, admin);
      expect(events.body).toHaveProperty('data.events', []);
    }
  });

  it('combines eventId and venueId with AND', async () => {
    const range = { from: '2026-12-01', to: '2026-12-10' };
    const venueOfB = fixture.B.venueId;
    const mismatch = await get(
      'overview',
      { ...range, eventId: fixture.A.id, venueId: venueOfB },
      admin,
    );
    expect(mismatch.body).toHaveProperty('data.bookingsMade.bookings', 0);
    const match = await get(
      'overview',
      { ...range, eventId: fixture.B.id, venueId: venueOfB },
      admin,
    );
    expect(match.body).toHaveProperty('data.bookingsMade.bookings', 3);
  });
});

describe('read-only (EC-AN-16)', () => {
  it('changes no row in any business table', async () => {
    const snapshot = () =>
      prisma.$queryRawUnsafe<{ t: string }[]>(
        `SELECT (SELECT json_agg(b ORDER BY id)::text FROM bookings b) ||
                (SELECT json_agg(e ORDER BY id)::text FROM events e) ||
                coalesce((SELECT json_agg(w ORDER BY id)::text FROM waitlist_entries w), '') ||
                coalesce((SELECT json_agg(o ORDER BY id)::text FROM notification_outbox o), '') ||
                (SELECT json_agg(u ORDER BY id)::text FROM users u) AS t`,
      );
    const before = await snapshot();
    for (const endpoint of ENDPOINTS) {
      for (const granularity of ['day', 'week', 'month']) {
        expect(
          (await get(endpoint, { from: '2026-11-01', to: '2026-12-31', granularity }, admin))
            .status,
        ).toBe(200);
      }
    }
    expect(await snapshot()).toEqual(before);
  });
});
