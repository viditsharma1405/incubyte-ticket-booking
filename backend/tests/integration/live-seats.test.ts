import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSeatHub, createPgSeatFeed } from '../../src/modules/live/index.js';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase, silentLogger } from '../helpers/database.js';
import { DAY, NOW, createEvent, inFuture } from '../helpers/events.js';
import { listen, openSeatStream, seatsFor } from '../helpers/sse.js';

/*
 * Live seat counts (ADR-022): a trigger on events NOTIFYs after commit; the API LISTENs and
 * pushes each change to every open GET /api/live/seats stream (Server-Sent Events).
 */

const prisma = createTestPrisma();
const feed = createPgSeatFeed({
  connectionString: process.env['DATABASE_URL'] ?? '',
  logger: silentLogger,
});
const app = createTestApp(prisma, { clock: { now: () => NOW }, seatFeed: feed });
let server: Awaited<ReturnType<typeof listen>>;
const streams: Awaited<ReturnType<typeof openSeatStream>>[] = [];
const open = async (session?: Session, base = server.baseUrl) => {
  const stream = await openSeatStream(base, session?.headers.Cookie);
  streams.push(stream);
  return stream;
};

let admin: Session;
let user: Session;
let event: Awaited<ReturnType<typeof createEvent>>;

beforeAll(async () => {
  await feed.ready();
  server = await listen(app);
});

beforeEach(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  await createUser(prisma, { email: 'user@example.com' });
  admin = await loginAs(app, 'admin@example.com');
  user = await loginAs(app, 'user@example.com');
  event = await createEvent(prisma, { seatsAvailable: 40, startsAt: inFuture(10 * DAY) });
});

afterEach(() => {
  streams.splice(0).forEach((stream) => stream.close());
});

afterAll(async () => {
  await server.close();
  await feed.close();
  await prisma.$disconnect();
});

const book = (tickets: number, id = event.id) =>
  request(app).post(`/api/events/${id}/book`).set(user.headers).send({ tickets });

describe('GET /api/live/seats (FR-LIVE-01)', () => {
  it('requires a session', async () => {
    const stream = await open();

    expect(stream.res.status).toBe(401);
    expect(((await stream.res.json()) as { error: { code: string } }).error.code).toBe(
      'UNAUTHENTICATED',
    );
  });

  it('opens an event stream that is never cached or buffered', async () => {
    const stream = await open(user);

    expect(stream.res.status).toBe(200);
    expect(stream.res.headers.get('content-type')).toMatch(/^text\/event-stream/);
    expect(stream.res.headers.get('cache-control')).toMatch(/no-cache/);
    expect(stream.res.headers.get('x-accel-buffering')).toBe('no');
  });

  it('starts with a snapshot of seats for upcoming events only', async () => {
    await createEvent(prisma, { startsAt: new Date(NOW.getTime() - DAY) }); // past
    await createEvent(prisma, { deletedAt: NOW }); // removed

    const stream = await open(user);

    expect(await stream.next()).toEqual({
      event: 'snapshot',
      data: [{ id: event.id, seatsAvailable: 40 }],
    });
  });

  it('pushes the new count when someone books, after the booking commits', async () => {
    const stream = await open(user);
    await stream.next();

    expect((await book(3)).status).toBe(201);

    expect(await stream.next(seatsFor(event.id))).toEqual({
      event: 'seats',
      data: { id: event.id, seatsAvailable: 37, removed: false },
    });
  });

  it('never announces a booking that failed (nothing is sent for a rolled-back request)', async () => {
    const stream = await open(user);
    await stream.next();

    expect((await book(41)).status).toBe(409);
    expect((await book(1)).status).toBe(201);

    // The first change for this event is the successful booking, not the refused one.
    expect((await stream.next(seatsFor(event.id))).data).toMatchObject({ seatsAvailable: 39 });
  });

  it('pushes seats back on sale when a booking is cancelled', async () => {
    const booking = (await book(5)).body as { data: { id: string } };
    const stream = await open(user);
    await stream.next();

    await request(app)
      .post(`/api/bookings/${booking.data.id}/cancel`)
      .set(user.headers)
      .expect(200);

    expect((await stream.next(seatsFor(event.id))).data).toMatchObject({ seatsAvailable: 40 });
  });

  it('pushes seats an admin adds', async () => {
    const stream = await open(user);
    await stream.next();

    await request(app)
      .post(`/api/events/${event.id}/add-seats`)
      .set(admin.headers)
      .send({ seats: 10 })
      .expect(200);

    expect((await stream.next(seatsFor(event.id))).data).toMatchObject({ seatsAvailable: 50 });
  });

  it('marks an event removed when an admin deletes it', async () => {
    const stream = await open(user);
    await stream.next();

    await request(app).delete(`/api/events/${event.id}`).set(admin.headers).expect(204);

    expect((await stream.next(seatsFor(event.id))).data).toEqual({
      id: event.id,
      seatsAvailable: 40,
      removed: true,
    });
  });

  it('reaches every open stream, including other users and admins', async () => {
    const mine = await open(user);
    const theirs = await open(admin);
    await mine.next();
    await theirs.next();

    await book(2);

    expect((await mine.next(seatsFor(event.id))).data).toMatchObject({ seatsAvailable: 38 });
    expect((await theirs.next(seatsFor(event.id))).data).toMatchObject({ seatsAvailable: 38 });
  });
});

describe('live stream safeguards', () => {
  const hub = createSeatHub();
  const limited = createTestApp(prisma, {
    clock: { now: () => NOW },
    seatFeed: hub,
    config: {
      LIVE_MAX_STREAMS: '2',
      LIVE_MAX_STREAMS_PER_USER: '1',
      LIVE_STREAM_MAX_SECONDS: '1',
    },
  });
  let limitedServer: Awaited<ReturnType<typeof listen>>;

  beforeAll(async () => {
    limitedServer = await listen(limited);
  });
  afterAll(async () => {
    await limitedServer.close();
  });

  it('sends a fresh snapshot when the feed asks for a resync (after a lost database connection)', async () => {
    const stream = await open(user, limitedServer.baseUrl);
    await stream.next();
    await prisma.event.update({ where: { id: event.id }, data: { seatsAvailable: 7 } });

    hub.publish({ type: 'resync' });

    // The waitlist frame that follows each snapshot (ADR-028) is not part of this check.
    expect(await stream.next((frame) => frame.event === 'snapshot')).toEqual({
      event: 'snapshot',
      data: [{ id: event.id, seatsAvailable: 7 }],
    });
  });

  it('limits open streams per user (429) and in total (503), and frees a slot on disconnect', async () => {
    const first = await open(user, limitedServer.baseUrl);
    await first.next();

    const second = await open(user, limitedServer.baseUrl);
    expect(second.res.status).toBe(429);
    expect(((await second.res.json()) as { error: { code: string } }).error.code).toBe(
      'TOO_MANY_STREAMS',
    );

    await (await open(admin, limitedServer.baseUrl)).next();
    await createUser(prisma, { email: 'third@example.com' });
    const third = await loginAs(limited, 'third@example.com');
    const over = await open(third, limitedServer.baseUrl);
    expect(over.res.status).toBe(503);
    expect(((await over.res.json()) as { error: { code: string } }).error.code).toBe(
      'LIVE_UNAVAILABLE',
    );

    first.close();
    await expect
      .poll(async () => (await open(third, limitedServer.baseUrl)).res.status, { timeout: 2_000 })
      .toBe(200);
  });

  it('ends a stream after its maximum lifetime, so the session is checked again on reconnect', async () => {
    const stream = await open(user, limitedServer.baseUrl);
    await stream.next();

    await Promise.race([
      stream.whenEnded,
      new Promise((_, reject) => setTimeout(() => reject(new Error('still open')), 3_000)),
    ]);
    expect(stream.ended).toBe(true);
  });
});
