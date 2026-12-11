import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createEvent } from '../helpers/events.js';
import { detailFields, expectError } from '../helpers/http.js';
import { createVenue, listedVenue } from '../helpers/venues.js';

/** GET /api/venues: the admin form's venue picker (ADR-019). */
const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => NOW } });

interface VenueOption {
  id: string;
  name: string;
  city: string;
  occupied: boolean;
}

let admin: Session;
let user: Session;
const list = (query: Record<string, string | string[]> = {}, session: Session = admin) =>
  request(app).get('/api/venues').query(query).set(session.headers);
const options = async (query: Record<string, string> = {}) => {
  const res = await list(query);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: VenueOption[] }).data;
};
const occupiedNames = async (query: Record<string, string>) =>
  (await options(query)).filter((v) => v.occupied).map((v) => `${v.name}, ${v.city}`);

beforeEach(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  await createUser(prisma, { email: 'user@example.com' });
  admin = await loginAs(app, 'admin@example.com');
  user = await loginAs(app, 'user@example.com');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/venues', () => {
  it('lists every active venue, sorted by city then name, none occupied without a date', async () => {
    const venues = await options();

    expect(venues).toHaveLength(30);
    expect(Object.keys(venues[0]!).sort()).toEqual(['city', 'id', 'name', 'occupied']);
    const sorted = [...venues].sort(
      (a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name),
    );
    expect(venues).toEqual(sorted);
    expect(venues.every((v) => !v.occupied)).toBe(true);
    expect(venues[0]).toMatchObject({ name: 'Narendra Modi Stadium', city: 'Ahmedabad' });
  });

  it('includes venues added by admins and leaves out inactive ones', async () => {
    await createVenue(prisma, { name: 'Sunset Lawn', city: 'Goa' });
    await createVenue(prisma, { name: 'Old Hall', city: 'Goa', isActive: false });

    const names = (await options()).map((v) => v.name);

    expect(names).toContain('Sunset Lawn');
    expect(names).not.toContain('Old Hall');
  });

  it('marks venues with an active event on the same date in India as occupied', async () => {
    const wankhede = await listedVenue(prisma, 'Wankhede Stadium', 'Mumbai');
    const eden = await listedVenue(prisma, 'Eden Gardens', 'Kolkata');
    const delhi = await listedVenue(prisma, 'Bharat Mandapam', 'New Delhi');
    await createEvent(prisma, { venueId: wankhede.id, startsAt: new Date('2027-03-01T04:00:00Z') });
    await createEvent(prisma, { venueId: eden.id, startsAt: new Date('2027-03-02T04:00:00Z') });
    await createEvent(prisma, {
      venueId: delhi.id,
      startsAt: new Date('2027-03-01T04:00:00Z'),
      deletedAt: NOW,
    });

    // 2027-03-01 in India: 2027-02-28T18:30Z to 2027-03-01T18:29:59.999Z.
    await expect(occupiedNames({ startsAt: '2027-03-01T18:29:59.999Z' })).resolves.toEqual([
      'Wankhede Stadium, Mumbai',
    ]);
    await expect(occupiedNames({ startsAt: '2027-03-01T22:00:00+05:30' })).resolves.toEqual([
      'Wankhede Stadium, Mumbai',
    ]);
    await expect(occupiedNames({ startsAt: '2027-03-01T18:30:00.000Z' })).resolves.toEqual([
      'Eden Gardens, Kolkata',
    ]);
  });

  it('does not count the event being edited (excludeEventId)', async () => {
    const wankhede = await listedVenue(prisma, 'Wankhede Stadium', 'Mumbai');
    const event = await createEvent(prisma, {
      venueId: wankhede.id,
      startsAt: new Date('2027-03-01T04:00:00Z'),
    });

    await expect(
      occupiedNames({ startsAt: '2027-03-01T10:00:00Z', excludeEventId: event.id }),
    ).resolves.toEqual([]);
  });

  it.each([
    ['a start time without a time zone', { startsAt: '2027-03-01T10:00:00' }, 'startsAt'],
    ['a start time that is not a date', { startsAt: 'tomorrow' }, 'startsAt'],
    [
      'a repeated start time',
      { startsAt: ['2027-03-01T10:00:00Z', '2027-03-02T10:00:00Z'] },
      'startsAt',
    ],
    ['an excludeEventId that is not a UUID', { excludeEventId: '42' }, 'excludeEventId'],
  ])('rejects %s with 400', async (_case, query, field) => {
    const error = expectError(await list(query), 400, 'VALIDATION_ERROR');

    expect(detailFields(error)).toEqual([field]);
  });

  it('requires a session (401) and the admin role (403)', async () => {
    expectError(await request(app).get('/api/venues'), 401, 'UNAUTHENTICATED');
    expectError(await list({}, user), 403, 'FORBIDDEN');
  });
});
