import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPgSeatFeed, createSeatHub } from '../../src/modules/live/index.js';
import { createSettableClock, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase, silentLogger } from '../helpers/database.js';
import { DAY, NOW, createEvent, inFuture } from '../helpers/events.js';
import { listen, openSeatStream, type SseFrame } from '../helpers/sse.js';
import { createTestWorker } from '../helpers/worker.js';

/*
 * Live waitlist updates (ADR-028, FR-LIVE-03, EC-LW-01…05): a trigger on waitlist_entries
 * NOTIFYs after commit, and each signed-in stream re-sends its own entries as a `waitlist`
 * frame when a change concerns it.
 */
type Entry = { id: string; status: string; position: number | null; event: { id: string } };

const prisma = createTestPrisma();
const clock = createSettableClock(NOW);
const feed = createPgSeatFeed({
  connectionString: process.env['DATABASE_URL'] ?? '',
  logger: silentLogger,
});
const app = createTestApp(prisma, { clock, seatFeed: feed });
const worker = createTestWorker(prisma, { clock });
let server: Awaited<ReturnType<typeof listen>>;
const streams: Awaited<ReturnType<typeof openSeatStream>>[] = [];

let seller: Session;
let ann: Session;
let ben: Session;
let soldOut: Awaited<ReturnType<typeof createEvent>>;
let other: Awaited<ReturnType<typeof createEvent>>;
let sellerBookingId: string;

const isWaitlist = (frame: SseFrame) => frame.event === 'waitlist';
const entries = (frame: SseFrame) => frame.data as Entry[];

/** Opens a stream and consumes its first waitlist frame (sent after the seat snapshot). */
async function open(session: Session) {
  const stream = await openSeatStream(server.baseUrl, session.headers.Cookie);
  streams.push(stream);
  const first = await stream.next(isWaitlist);
  return { stream, first: entries(first) };
}
const join = (session: Session, eventId = soldOut.id) =>
  request(app).post(`/api/events/${eventId}/waitlist`).set(session.headers);
const expectNoWaitlistFrame = (stream: Awaited<ReturnType<typeof openSeatStream>>) =>
  expect(stream.next(isWaitlist, 400)).rejects.toThrow('no matching SSE frame in time');

beforeAll(async () => {
  await feed.ready();
  server = await listen(app);
});

beforeEach(async () => {
  await resetDatabase(prisma);
  clock.set(NOW);
  for (const email of ['seller@example.com', 'ann@example.com', 'ben@example.com']) {
    await createUser(prisma, { email });
  }
  seller = await loginAs(app, 'seller@example.com');
  ann = await loginAs(app, 'ann@example.com');
  ben = await loginAs(app, 'ben@example.com');
  soldOut = await createEvent(prisma, { seatsAvailable: 2, startsAt: inFuture(10 * DAY) });
  other = await createEvent(prisma, { seatsAvailable: 1, startsAt: inFuture(10 * DAY) });
  const res = await request(app)
    .post(`/api/events/${soldOut.id}/book`)
    .set(seller.headers)
    .send({ tickets: 2 });
  sellerBookingId = (res.body as { data: { id: string } }).data.id;
});

afterEach(() => {
  streams.splice(0).forEach((stream) => stream.close());
});

afterAll(async () => {
  await server.close();
  await feed.close();
  await prisma.$disconnect();
});

describe('waitlist frames on GET /api/live/seats (FR-LIVE-03)', () => {
  it('sends the account’s entries after the seat snapshot, empty when none (EC-LW-01)', async () => {
    const stream = await openSeatStream(server.baseUrl, ann.headers.Cookie);
    streams.push(stream);

    const firstTwo = [await stream.next(), await stream.next()];

    expect(firstTwo.map((frame) => frame.event)).toEqual(['snapshot', 'waitlist']);
    expect(firstTwo[1]!.data).toEqual([]);
  });

  it('sends the new list after the account joins, with its position (EC-LW-02)', async () => {
    const { stream } = await open(ann);

    expect((await join(ann)).status).toBe(201);

    const list = entries(await stream.next(isWaitlist));
    expect(list).toMatchObject([{ status: 'waiting', position: 1, event: { id: soldOut.id } }]);
  });

  it('pushes "notified" when tickets come back, without a reload (EC-LW-02)', async () => {
    await join(ann);
    const { stream, first } = await open(ann);
    expect(first).toMatchObject([{ status: 'waiting' }]);

    await request(app).post(`/api/bookings/${sellerBookingId}/cancel`).set(seller.headers).send({
      tickets: 1,
    });
    await worker.tick();

    const list = entries(
      await stream.next((f) => isWaitlist(f) && entries(f)[0]?.status === 'notified'),
    );
    expect(list).toMatchObject([{ status: 'notified', event: { id: soldOut.id } }]);
  });

  it('moves the account up when someone ahead leaves (EC-LW-03)', async () => {
    const annEntry = (await join(ann)).body as { data: { id: string } };
    await join(ben);
    const { stream, first } = await open(ben);
    expect(first).toMatchObject([{ position: 2 }]);

    await request(app).delete(`/api/waitlist/${annEntry.data.id}`).set(ann.headers);

    const list = entries(await stream.next(isWaitlist));
    expect(list).toMatchObject([{ status: 'waiting', position: 1 }]);
  });

  it('sends nothing for an event the account is not waiting on (EC-LW-04)', async () => {
    await join(ann);
    const { stream } = await open(ann);
    await request(app)
      .post(`/api/events/${other.id}/book`)
      .set(seller.headers)
      .send({ tickets: 1 });

    expect((await join(ben, other.id)).status).toBe(201);

    await expectNoWaitlistFrame(stream);
  });

  it('never sends another account’s entries (EC-LW-05)', async () => {
    await join(ann);
    const { stream } = await open(ann);

    await join(ben);

    const list = entries(await stream.next(isWaitlist));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ position: 1 });
    const own = (await request(app).get('/api/waitlist/me').set(ann.headers)).body as {
      data: Entry[];
    };
    expect(list).toEqual(own.data);
  });
});

describe('after a resync (lost database listener)', () => {
  it('sends a fresh seat snapshot and a fresh waitlist frame', async () => {
    const hub = createSeatHub();
    const hubApp = createTestApp(prisma, { clock, seatFeed: hub });
    const hubServer = await listen(hubApp);
    try {
      await join(ann);
      const stream = await openSeatStream(hubServer.baseUrl, ann.headers.Cookie);
      streams.push(stream);
      await stream.next(isWaitlist);

      hub.publish({ type: 'resync' });

      expect((await stream.next()).event).toBe('snapshot');
      expect(entries(await stream.next(isWaitlist))).toMatchObject([{ status: 'waiting' }]);
    } finally {
      streams.splice(0).forEach((open) => open.close());
      await hubServer.close();
    }
  });
});
