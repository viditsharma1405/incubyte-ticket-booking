import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { DAY, NOW, createEvent, inFuture } from '../helpers/events.js';
import { detailFields, expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => NOW } });

let user: Session;
const search = (query: Record<string, string | string[]>) =>
  request(app).get('/api/events/search').query(query).set('Cookie', user.headers.Cookie);
const codes = (res: request.Response) => {
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: { code: string }[] }).data.map((event) => event.code);
};

// One fixed data set for every read-only search test.
beforeAll(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'user@example.com' });
  user = await loginAs(app, 'user@example.com');
  const event = (
    code: string,
    name: string,
    venue: string,
    category: 'concert' | 'conference' | 'sports',
    days: number,
    price: string,
  ) =>
    createEvent(prisma, {
      code,
      name,
      venue,
      category,
      startsAt: inFuture(days * DAY),
      ticketPrice: price,
    });
  await event('ROCK', 'Rock Night', 'City Arena', 'concert', 2, '49.99');
  await event('JAZZ', 'Jazz Evening', 'Blue Note Hall', 'concert', 5, '30.00');
  await event('TECH', 'Tech Summit', 'Expo Centre', 'conference', 10, '199.00');
  await event('FOOT', 'Football Final', 'City Stadium', 'sports', 20, '75.50');
  await event('PAST', 'Rock Classics', 'City Arena', 'concert', -1, '20.00');
  await createEvent(prisma, {
    code: 'GONE',
    name: 'Rock Deleted',
    venue: 'City Arena',
    deletedAt: NOW,
  });
  await event('PCT', '100% Live', 'Club', 'concert', 30, '10.00');
  await event('UNDER', 'Rock_Fest', 'Club', 'concert', 31, '10.00');
  await event('PLAIN', 'Rockfest', 'Club', 'concert', 32, '10.00');
});

afterAll(async () => {
  await prisma.$disconnect();
});

const at = (days: number) => inFuture(days * DAY).toISOString();

describe('GET /api/events/search (FR-EVT-04)', () => {
  it('without filters returns the upcoming list (EC-SRC-07)', async () => {
    expect(codes(await search({}))).toEqual([
      'ROCK',
      'JAZZ',
      'TECH',
      'FOOT',
      'PCT',
      'UNDER',
      'PLAIN',
    ]);
  });

  it('matches part of the name in any case, only upcoming and not deleted (EC-SRC-01)', async () => {
    expect(codes(await search({ name: 'rOcK n' }))).toEqual(['ROCK']);
  });

  it('matches part of the venue (EC-SRC-02)', async () => {
    expect(codes(await search({ venue: 'city' }))).toEqual(['ROCK', 'FOOT']);
  });

  it('matches the category exactly (EC-SRC-03)', async () => {
    expect(codes(await search({ category: 'conference' }))).toEqual(['TECH']);
  });

  describe('date range, inclusive (EC-SRC-04)', () => {
    it('from only', async () => {
      expect(codes(await search({ from: at(5) }))).toEqual([
        'JAZZ',
        'TECH',
        'FOOT',
        'PCT',
        'UNDER',
        'PLAIN',
      ]);
    });

    it('to only', async () => {
      expect(codes(await search({ to: at(5) }))).toEqual(['ROCK', 'JAZZ']);
    });

    it('both', async () => {
      expect(codes(await search({ from: at(5), to: at(10) }))).toEqual(['JAZZ', 'TECH']);
    });

    it('a range entirely in the past finds nothing (EC-SRC-11)', async () => {
      expect(codes(await search({ from: at(-10), to: at(-1) }))).toEqual([]);
    });

    it('accepts bounds with an offset', async () => {
      const fromWithOffset = '2027-01-20T15:30:00.000+05:30'; // = NOW + 5 days, 10:00Z
      expect(codes(await search({ from: fromWithOffset, to: at(5) }))).toEqual(['JAZZ']);
    });
  });

  describe('price range, inclusive (EC-SRC-05)', () => {
    it('minimum only', async () => {
      expect(codes(await search({ minPrice: '49.99' }))).toEqual(['ROCK', 'TECH', 'FOOT']);
    });

    it('maximum only', async () => {
      expect(codes(await search({ maxPrice: '30' }))).toEqual(['JAZZ', 'PCT', 'UNDER', 'PLAIN']);
    });

    it('both', async () => {
      expect(codes(await search({ minPrice: '30.00', maxPrice: '75.50' }))).toEqual([
        'ROCK',
        'JAZZ',
        'FOOT',
      ]);
    });

    it('an exact price', async () => {
      expect(codes(await search({ minPrice: '199', maxPrice: '199' }))).toEqual(['TECH']);
    });
  });

  it('combines filters with AND (EC-SRC-06)', async () => {
    expect(codes(await search({ category: 'concert', venue: 'city', maxPrice: '49.99' }))).toEqual([
      'ROCK',
    ]);
  });

  it('returns an empty list when nothing matches', async () => {
    expect(codes(await search({ name: 'opera' }))).toEqual([]);
  });

  it('matches % and _ literally (EC-SRC-10)', async () => {
    expect(codes(await search({ name: '%' }))).toEqual(['PCT']);
    expect(codes(await search({ name: 'k_f' }))).toEqual(['UNDER']);
  });

  it('treats SQL in a search term as plain text', async () => {
    expect(codes(await search({ name: "'; DELETE FROM events; --" }))).toEqual([]);
    await expect(prisma.event.count()).resolves.toBe(9);
  });

  it('ignores unknown parameters', async () => {
    expect(codes(await search({ category: 'sports', sort: 'price', page: '2' }))).toEqual(['FOOT']);
  });

  describe('rejects invalid filters with 400 (EC-SRC-08/09)', () => {
    it.each([
      ['from after to', { from: at(10), to: at(5) }, 'to'],
      ['minPrice above maxPrice', { minPrice: '50', maxPrice: '40' }, 'maxPrice'],
      ['a non-numeric price', { minPrice: 'cheap' }, 'minPrice'],
      ['a negative price', { maxPrice: '-1' }, 'maxPrice'],
      ['an invalid date', { from: 'tomorrow' }, 'from'],
      ['a date without a time zone', { to: '2027-02-01T00:00:00' }, 'to'],
      ['an unknown category', { category: 'opera' }, 'category'],
      ['an empty name', { name: '' }, 'name'],
      ['a name longer than 150 characters', { name: 'a'.repeat(151) }, 'name'],
      ['a repeated parameter', { venue: ['City', 'Club'] }, 'venue'],
    ])('%s', async (_case, query, field) => {
      const error = expectError(await search(query), 400, 'VALIDATION_ERROR');

      expect(detailFields(error)).toEqual([field]);
    });
  });

  it('requires a session (EC-SRC-13)', async () => {
    expectError(await request(app).get('/api/events/search'), 401, 'UNAUTHENTICATED');
  });
});
