import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createEvent } from '../helpers/events.js';
import { detailFields, expectError } from '../helpers/http.js';
import { createVenue, customVenuesNamed, listedVenue } from '../helpers/venues.js';

/**
 * Venue scheduling (ADR-019): one active event per venue per calendar date in India
 * (Asia/Kolkata, UTC+05:30), enforced by the database; new venues saved with their event.
 */
const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => NOW } });

// 2027-03-01 in India runs from 2027-02-28T18:30:00Z to 2027-03-01T18:29:59.999Z.
const MARCH_1_EVENING = '2027-03-01T14:00:00.000Z'; // 19:30 in India
const MARCH_1_MORNING = '2027-03-01T04:00:00.000Z'; // 09:30 in India

let admin: Session;
let wankhede: { id: string };
let eden: { id: string };
let sequence = 0;

const body = (overrides: Record<string, unknown> = {}) => {
  sequence += 1;
  return {
    code: `TEST-${sequence}`,
    name: 'Rock Night',
    venueId: wankhede.id,
    category: 'concert',
    startsAt: MARCH_1_EVENING,
    ticketPrice: 49.99,
    seatsAvailable: 120,
    ...overrides,
  };
};
const create = (payload: unknown) =>
  request(app)
    .post('/api/events')
    .set(admin.headers)
    .send(payload as object);
const update = (id: string, payload: unknown) =>
  request(app)
    .put(`/api/events/${id}`)
    .set(admin.headers)
    .send(payload as object);
const withoutVenueId = ({ venueId: _ignored, ...rest }: Record<string, unknown>) => rest;

beforeEach(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  admin = await loginAs(app, 'admin@example.com');
  wankhede = await listedVenue(prisma, 'Wankhede Stadium', 'Mumbai');
  eden = await listedVenue(prisma, 'Eden Gardens', 'Kolkata');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('one event per venue per calendar date (ADR-019)', () => {
  it('rejects a second event at the same venue on the same date, at any time, with 409', async () => {
    expect((await create(body())).status).toBe(201);

    const error = expectError(
      await create(body({ startsAt: MARCH_1_MORNING })),
      409,
      'VENUE_UNAVAILABLE',
    );

    expect(error.message).toBe('Wankhede Stadium, Mumbai already has an event on 2027-03-01.');
    await expect(prisma.event.count()).resolves.toBe(1);
  });

  it('decides the date in India time: the venue is free again from midnight', async () => {
    await create(body());

    const lastMoment = await create(body({ startsAt: '2027-03-01T18:29:59.999Z' }));
    const nextDay = await create(body({ startsAt: '2027-03-01T18:30:00.000Z' }));
    const firstMoment = await create(body({ startsAt: '2027-02-28T18:30:00.000Z' }));
    const dayBefore = await create(body({ startsAt: '2027-02-28T18:29:59.999Z' }));

    expectError(lastMoment, 409, 'VENUE_UNAVAILABLE');
    expect(nextDay.status).toBe(201);
    expectError(firstMoment, 409, 'VENUE_UNAVAILABLE');
    expect(dayBefore.status).toBe(201);
  });

  it('allows events at different venues on the same date and time', async () => {
    await create(body());

    expect((await create(body({ venueId: eden.id }))).status).toBe(201);
  });

  it('does not count deleted events: their date is free', async () => {
    await createEvent(prisma, {
      venueId: wankhede.id,
      startsAt: new Date(MARCH_1_EVENING),
      deletedAt: NOW,
    });

    expect((await create(body())).status).toBe(201);
  });

  it('reports a taken code before an occupied venue', async () => {
    await create(body({ code: 'ROCK-2027' }));

    expectError(await create(body({ code: 'ROCK-2027' })), 409, 'EVENT_CODE_TAKEN');
  });

  it('applies to venues added by admins as well', async () => {
    await create(withoutVenueId(body({ newVenue: { name: 'Sunset Lawn', city: 'Goa' } })));

    const res = await create(
      withoutVenueId(body({ newVenue: { name: ' sunset  lawn ', city: 'GOA' } })),
    );

    expectError(res, 409, 'VENUE_UNAVAILABLE');
    await expect(customVenuesNamed(prisma, 'Sunset Lawn')).resolves.toHaveLength(1);
  });

  it('schedules exactly one of many concurrent requests for the same venue and date', async () => {
    for (const startsAt of [
      MARCH_1_EVENING,
      '2027-03-02T14:00:00.000Z',
      '2027-03-03T14:00:00.000Z',
    ]) {
      const results = await Promise.all(
        Array.from({ length: 10 }, () => create(body({ startsAt }))),
      );

      expect(results.filter((res) => res.status === 201)).toHaveLength(1);
      for (const res of results.filter((r) => r.status !== 201)) {
        expectError(res, 409, 'VENUE_UNAVAILABLE');
      }
    }
    await expect(prisma.event.count()).resolves.toBe(3);
  });
});

describe('new venues ("Other – Add a new venue")', () => {
  it('saves the venue, normalising spaces, and creates the event there', async () => {
    const res = await create(
      withoutVenueId(body({ newVenue: { name: '  Sunset   Lawn ', city: ' North  Goa ' } })),
    );

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ data: { venue: 'Sunset Lawn', city: 'North Goa' } });
    const [venue] = await customVenuesNamed(prisma, 'Sunset Lawn');
    expect(venue).toMatchObject({ city: 'North Goa', isActive: true, isPredefined: false });
    expect((res.body as { data: { venueId: string } }).data.venueId).toBe(venue?.id);
  });

  it('reuses the existing venue with the same name and city, ignoring case and spaces', async () => {
    const before = await prisma.venue.count();

    const res = await create(
      withoutVenueId(body({ newVenue: { name: 'WANKHEDE  stadium', city: 'mumbai' } })),
    );

    expect(res.body).toMatchObject({
      data: { venueId: wankhede.id, venue: 'Wankhede Stadium', city: 'Mumbai' },
    });
    await expect(prisma.venue.count()).resolves.toBe(before);
  });

  it('treats the same name in another city as another venue', async () => {
    const res = await create(
      withoutVenueId(body({ newVenue: { name: 'Wankhede Stadium', city: 'Pune' } })),
    );

    expect(res.status).toBe(201);
    expect((res.body as { data: { venueId: string } }).data.venueId).not.toBe(wankhede.id);
  });

  it('keeps no new venue when the event is rejected (one transaction)', async () => {
    await create(body({ code: 'ROCK-2027' }));

    const res = await create(
      withoutVenueId(
        body({ code: 'ROCK-2027', newVenue: { name: 'Brand New Hall', city: 'Pune' } }),
      ),
    );

    expectError(res, 409, 'EVENT_CODE_TAKEN');
    await expect(customVenuesNamed(prisma, 'Brand New Hall')).resolves.toHaveLength(0);
  });

  it('stores one venue when several events add it at once', async () => {
    const results = await Promise.all(
      [2, 3, 4, 5, 6].map((day) =>
        create(
          withoutVenueId(
            body({
              startsAt: `2027-03-0${day}T14:00:00.000Z`,
              newVenue: { name: 'Riverside Grounds', city: 'Pune' },
            }),
          ),
        ),
      ),
    );

    expect(results.map((res) => res.status)).toEqual([201, 201, 201, 201, 201]);
    const venues = await customVenuesNamed(prisma, 'Riverside Grounds');
    expect(venues).toHaveLength(1);
    await expect(prisma.event.count({ where: { venueId: venues[0]?.id } })).resolves.toBe(5);
  });
});

describe('venue validation (400 VALIDATION_ERROR, nothing stored)', () => {
  it.each([
    ['no venue at all', (b: Record<string, unknown>) => withoutVenueId(b), 'venueId'],
    [
      'both venueId and newVenue',
      (b: Record<string, unknown>) => ({ ...b, newVenue: { name: 'Hall', city: 'Pune' } }),
      'venueId',
    ],
    [
      'a venueId that is not a UUID',
      (b: Record<string, unknown>) => ({ ...b, venueId: 'x' }),
      'venueId',
    ],
    [
      'the old free-text venue',
      (b: Record<string, unknown>) => ({ ...withoutVenueId(b), venue: 'City Arena' }),
      'venueId',
    ],
    [
      'a new venue without a name',
      (b: Record<string, unknown>) => ({
        ...withoutVenueId(b),
        newVenue: { name: ' ', city: 'Pune' },
      }),
      'newVenue.name',
    ],
    [
      'a new venue without a city',
      (b: Record<string, unknown>) => ({ ...withoutVenueId(b), newVenue: { name: 'Hall' } }),
      'newVenue.city',
    ],
    [
      'a new venue name longer than 150 characters',
      (b: Record<string, unknown>) => ({
        ...withoutVenueId(b),
        newVenue: { name: 'a'.repeat(151), city: 'Pune' },
      }),
      'newVenue.name',
    ],
    [
      'a new venue city longer than 80 characters',
      (b: Record<string, unknown>) => ({
        ...withoutVenueId(b),
        newVenue: { name: 'Hall', city: 'a'.repeat(81) },
      }),
      'newVenue.city',
    ],
    [
      'a new venue that is not an object',
      (b: Record<string, unknown>) => ({ ...withoutVenueId(b), newVenue: 'Hall, Pune' }),
      'newVenue',
    ],
  ])('rejects %s', async (_case, change, field) => {
    const error = expectError(await create(change(body())), 400, 'VALIDATION_ERROR');

    expect(detailFields(error)).toEqual([field]);
    await expect(prisma.event.count()).resolves.toBe(0);
  });

  it('rejects a venue that does not exist', async () => {
    const error = expectError(
      await create(body({ venueId: '00000000-0000-4000-8000-000000000000' })),
      400,
      'VALIDATION_ERROR',
    );

    expect(error.details).toEqual([{ field: 'venueId', message: 'must be an active venue' }]);
  });

  it('rejects an inactive venue, chosen or typed as new', async () => {
    const closed = await createVenue(prisma, { name: 'Old Hall', city: 'Pune', isActive: false });

    const chosen = await create(body({ venueId: closed.id }));
    const typed = await create(
      withoutVenueId(body({ newVenue: { name: 'old hall', city: 'pune' } })),
    );

    expect(detailFields(expectError(chosen, 400, 'VALIDATION_ERROR'))).toEqual(['venueId']);
    expect(detailFields(expectError(typed, 400, 'VALIDATION_ERROR'))).toEqual(['newVenue']);
    await expect(prisma.event.count()).resolves.toBe(0);
  });
});

describe('updates check the venue and date too (PUT /api/events/:id)', () => {
  let event: { id: string };

  beforeEach(async () => {
    event = await createEvent(prisma, {
      venueId: wankhede.id,
      startsAt: new Date(MARCH_1_EVENING),
    });
  });

  const reload = () => prisma.event.findUniqueOrThrow({ where: { id: event.id } });

  it('rejects moving to a venue that is occupied on that date, and changes nothing', async () => {
    await createEvent(prisma, { venueId: eden.id, startsAt: new Date(MARCH_1_MORNING) });
    const before = await reload();

    expectError(
      await update(event.id, { venueId: eden.id, name: 'Moved' }),
      409,
      'VENUE_UNAVAILABLE',
    );

    expect(await reload()).toEqual(before);
  });

  it('rejects moving to a date when its venue is occupied', async () => {
    await createEvent(prisma, { venueId: wankhede.id, startsAt: new Date('2027-03-05T14:00:00Z') });

    expectError(
      await update(event.id, { startsAt: '2027-03-05T06:00:00.000Z' }),
      409,
      'VENUE_UNAVAILABLE',
    );
  });

  it('is no conflict when the venue and date stay the same', async () => {
    expect((await update(event.id, { name: 'Renamed' })).status).toBe(200);
    expect((await update(event.id, { venueId: wankhede.id })).status).toBe(200);
    expect((await update(event.id, { startsAt: MARCH_1_MORNING })).status).toBe(200);
  });

  it('moves the event to a free venue and returns the venue and city', async () => {
    const res = await update(event.id, { venueId: eden.id });

    expect(res.body).toMatchObject({
      data: { venueId: eden.id, venue: 'Eden Gardens', city: 'Kolkata' },
    });
  });

  it('accepts a new venue and saves it for reuse', async () => {
    const res = await update(event.id, { newVenue: { name: 'Sunset Lawn', city: 'Goa' } });

    expect(res.body).toMatchObject({ data: { venue: 'Sunset Lawn', city: 'Goa' } });
    await expect(customVenuesNamed(prisma, 'Sunset Lawn')).resolves.toHaveLength(1);
  });

  it('can take the date of a deleted event', async () => {
    await createEvent(prisma, {
      venueId: eden.id,
      startsAt: new Date(MARCH_1_MORNING),
      deletedAt: NOW,
    });

    expect((await update(event.id, { venueId: eden.id })).status).toBe(200);
  });

  it('keeps an inactive venue on other changes, but no event may move there', async () => {
    const other = await createEvent(prisma, {
      venueId: eden.id,
      startsAt: new Date(MARCH_1_EVENING),
    });
    await prisma.venue.update({ where: { id: wankhede.id }, data: { isActive: false } });

    expect((await update(event.id, { name: 'Still here' })).status).toBe(200);
    const error = expectError(
      await update(other.id, { venueId: wankhede.id, startsAt: '2027-03-09T14:00:00.000Z' }),
      400,
      'VALIDATION_ERROR',
    );
    expect(detailFields(error)).toEqual(['venueId']);
  });

  it.each([
    [
      'both venueId and newVenue',
      {
        venueId: '00000000-0000-4000-8000-000000000000',
        newVenue: { name: 'Hall', city: 'Pune' },
      },
      'venueId',
    ],
    ['a null venueId', { venueId: null }, 'venueId'],
    ['a new venue without a city', { newVenue: { name: 'Hall' } }, 'newVenue.city'],
  ])('rejects %s', async (_case, payload, field) => {
    const error = expectError(await update(event.id, payload), 400, 'VALIDATION_ERROR');

    expect(detailFields(error)).toEqual([field]);
  });

  it('lets only one of two concurrent moves take the same venue and date', async () => {
    const other = await createEvent(prisma, {
      venueId: eden.id,
      startsAt: new Date(MARCH_1_EVENING),
    });
    const target = await listedVenue(prisma, 'Bharat Mandapam', 'New Delhi');
    const move = { venueId: target.id, startsAt: '2027-03-10T14:00:00.000Z' };

    const results = await Promise.all([update(event.id, move), update(other.id, move)]);

    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    await expect(prisma.event.count({ where: { venueId: target.id } })).resolves.toBe(1);
  });
});
