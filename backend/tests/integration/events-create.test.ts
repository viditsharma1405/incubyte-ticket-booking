import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { TEST_ORIGIN, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createEvent } from '../helpers/events.js';
import { listedVenue } from '../helpers/venues.js';
import { detailFields, expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => NOW } });

/** Set in beforeEach to the listed venue Wankhede Stadium, Mumbai (ADR-019). */
let valid: {
  code: string;
  name: string;
  venueId: string;
  category: string;
  startsAt: string;
  ticketPrice: number;
  seatsAvailable: number;
};
const base = {
  code: 'rock-2027',
  name: 'Rock Night',
  category: 'concert',
  startsAt: '2027-03-01T14:00:00.000Z',
  ticketPrice: 49.99,
  seatsAvailable: 120,
};
let wankhede: { id: string };

let admin: Session;
let user: Session;
const create = (body: unknown, session: Session = admin) =>
  request(app)
    .post('/api/events')
    .set(session.headers)
    .send(body as object);

beforeEach(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  await createUser(prisma, { email: 'user@example.com' });
  admin = await loginAs(app, 'admin@example.com');
  user = await loginAs(app, 'user@example.com');
  wankhede = await listedVenue(prisma, 'Wankhede Stadium', 'Mumbai');
  valid = { ...base, venueId: wankhede.id };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /api/events', () => {
  it('lets an admin create an event and returns it (EC-EVT-01)', async () => {
    const res = await create(valid);

    expect(res.status).toBe(201);
    const { data } = res.body as { data: Record<string, unknown> };
    expect(Object.keys(data).sort()).toEqual([
      'category',
      'city',
      'code',
      'createdAt',
      'id',
      'name',
      'seatsAvailable',
      'startsAt',
      'ticketPrice',
      'updatedAt',
      'venue',
      'venueId',
    ]);
    expect(data).toMatchObject({
      code: 'ROCK-2027',
      name: 'Rock Night',
      venueId: wankhede.id,
      venue: 'Wankhede Stadium',
      city: 'Mumbai',
      category: 'concert',
      startsAt: '2027-03-01T14:00:00.000Z',
      ticketPrice: '49.99',
      seatsAvailable: 120,
    });
    const stored = await prisma.event.findUniqueOrThrow({ where: { code: 'ROCK-2027' } });
    expect(stored.ticketPrice.toFixed(2)).toBe('49.99');
  });

  it('normalises the code to uppercase and trims text fields', async () => {
    const res = await create({
      ...valid,
      code: '  rock-2027 ',
      name: ' Rock Night ',
    });

    expect(res.body).toMatchObject({ data: { code: 'ROCK-2027', name: 'Rock Night' } });
  });

  it('stores a start time given with an offset in UTC', async () => {
    const res = await create({ ...valid, startsAt: '2027-03-01T19:30:00+05:30' });

    expect(res.body).toMatchObject({ data: { startsAt: '2027-03-01T14:00:00.000Z' } });
  });

  it('accepts a price given as a numeric string', async () => {
    expect((await create({ ...valid, ticketPrice: '19.9' })).body).toMatchObject({
      data: { ticketPrice: '19.90' },
    });
  });

  it('accepts a free event (EC-EVT-09)', async () => {
    expect((await create({ ...valid, ticketPrice: 0 })).body).toMatchObject({
      data: { ticketPrice: '0.00' },
    });
  });

  it('accepts zero seats: the event starts sold out (EC-EVT-11)', async () => {
    expect((await create({ ...valid, seatsAvailable: 0 })).body).toMatchObject({
      data: { seatsAvailable: 0 },
    });
  });

  it('accepts exactly MAX_SEATS_PER_EVENT seats', async () => {
    expect((await create({ ...valid, seatsAvailable: 1_000_000 })).status).toBe(201);
  });

  it('accepts an event starting 1 ms after now', async () => {
    const res = await create({ ...valid, startsAt: new Date(NOW.getTime() + 1).toISOString() });

    expect(res.status).toBe(201);
  });

  describe('event codes are unique, permanently (BR-01, ADR-006)', () => {
    it('rejects an existing code with 409 EVENT_CODE_TAKEN (EC-EVT-02)', async () => {
      await create(valid);

      const res = await create({ ...valid, name: 'Another Night' });

      expectError(res, 409, 'EVENT_CODE_TAKEN');
      await expect(prisma.event.count()).resolves.toBe(1);
    });

    it('treats a code in another case as the same code (EC-EVT-03)', async () => {
      await create(valid);

      expectError(await create({ ...valid, code: 'Rock-2027' }), 409, 'EVENT_CODE_TAKEN');
    });

    it('keeps the code of a deleted event reserved (EC-EVT-27)', async () => {
      await createEvent(prisma, { code: 'ROCK-2027', deletedAt: NOW });

      const error = expectError(await create(valid), 409, 'EVENT_CODE_TAKEN');

      expect(error.message).toContain('ROCK-2027');
    });

    it('creates exactly one event when the same code is submitted twice at once (EC-EVT-04)', async () => {
      // Same venue and date too: the code is reported, as it is checked first (ADR-019).
      const results = await Promise.all([create(valid), create(valid)]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
      await expect(prisma.event.count()).resolves.toBe(1);
    });
  });

  describe('validation (400 VALIDATION_ERROR, nothing stored)', () => {
    it('lists every missing field; the code is optional (EC-EVT-05, ADR-020)', async () => {
      const error = expectError(await create({}), 400, 'VALIDATION_ERROR');

      expect(detailFields(error)).toEqual([
        'category',
        'name',
        'seatsAvailable',
        'startsAt',
        'ticketPrice',
        'venueId',
      ]);
    });

    it.each([
      ['a one-character code', { code: 'R' }, 'code'],
      ['a code with a space', { code: 'ROCK 2027' }, 'code'],
      ['a code with an underscore', { code: 'ROCK_2027' }, 'code'],
      ['a code longer than 30 characters', { code: 'A'.repeat(31) }, 'code'],
      ['a blank code', { code: '   ' }, 'code'],
      ['a code that is not a string', { code: 42 }, 'code'],
      ['a blank name (EC-EVT-06)', { name: '   ' }, 'name'],
      ['a name longer than 150 characters', { name: 'a'.repeat(151) }, 'name'],
      ['an unknown category (EC-EVT-07)', { category: 'opera' }, 'category'],
      ['a category in another case', { category: 'Concert' }, 'category'],
      ['a negative price (EC-EVT-08)', { ticketPrice: -1 }, 'ticketPrice'],
      ['a price with three decimals', { ticketPrice: 49.999 }, 'ticketPrice'],
      ['a non-numeric price', { ticketPrice: 'free' }, 'ticketPrice'],
      ['a price above 99 999 999.99', { ticketPrice: 100_000_000 }, 'ticketPrice'],
      ['negative seats (EC-EVT-10)', { seatsAvailable: -1 }, 'seatsAvailable'],
      ['fractional seats', { seatsAvailable: 1.5 }, 'seatsAvailable'],
      ['seats as a string', { seatsAvailable: '10' }, 'seatsAvailable'],
      ['seats above MAX_SEATS_PER_EVENT', { seatsAvailable: 1_000_001 }, 'seatsAvailable'],
      ['seats beyond the integer range', { seatsAvailable: 1e12 }, 'seatsAvailable'],
      [
        'a start time without a time zone (EC-EVT-12)',
        { startsAt: '2027-03-01T14:00:00' },
        'startsAt',
      ],
      ['a date without a time', { startsAt: '2027-03-01' }, 'startsAt'],
      ['an impossible date', { startsAt: '2027-02-30T14:00:00Z' }, 'startsAt'],
      ['a start time that is not a date', { startsAt: 'next friday' }, 'startsAt'],
      ['a start time in the past', { startsAt: '2027-01-15T09:59:59.999Z' }, 'startsAt'],
      ['a start time exactly now', { startsAt: NOW.toISOString() }, 'startsAt'],
    ])('rejects %s', async (_case, change, field) => {
      const error = expectError(await create({ ...valid, ...change }), 400, 'VALIDATION_ERROR');

      expect(detailFields(error)).toEqual([field]);
      await expect(prisma.event.count()).resolves.toBe(0);
    });
  });

  describe('authorization (FR-AUTH-03/04)', () => {
    it('rejects a request without a session with 401', async () => {
      const res = await request(app).post('/api/events').send(valid);

      expectError(res, 401, 'UNAUTHENTICATED');
    });

    it('rejects a normal user with 403 FORBIDDEN and stores nothing (EC-EVT-13)', async () => {
      expectError(await create(valid, user), 403, 'FORBIDDEN');
      await expect(prisma.event.count()).resolves.toBe(0);
    });

    it('rejects an admin request without the CSRF token', async () => {
      const res = await request(app)
        .post('/api/events')
        .set('Cookie', admin.headers.Cookie)
        .send(valid);

      expectError(res, 403, 'CSRF_REJECTED');
      await expect(prisma.event.count()).resolves.toBe(0);
    });

    it('rejects a request from another origin', async () => {
      const res = await create(valid).set('Origin', 'https://evil.example');

      expectError(res, 403, 'CSRF_REJECTED');
    });

    it('accepts the request from the configured origin', async () => {
      expect((await create(valid).set('Origin', TEST_ORIGIN)).status).toBe(201);
    });
  });
});
