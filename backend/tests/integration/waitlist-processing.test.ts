import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createSettableClock, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createConfirmedBooking, createEvent, inFuture } from '../helpers/events.js';
import { expectError } from '../helpers/http.js';
import { createTestWorker } from '../helpers/worker.js';

/*
 * Who is notified, and when (FR-WL-03...06, BR-22...25, AMB-36). The worker is ticked by hand
 * with a settable clock. A notification is not a reservation: seats never change here.
 */
const prisma = createTestPrisma();
const clock = createSettableClock(NOW);
const app = createTestApp(prisma, { clock });
const worker = createTestWorker(prisma, { clock });
const MINUTE = 60_000;
const WINDOW = 30 * MINUTE;

type Who = 'ana' | 'ben' | 'cai' | 'dev' | 'admin1' | 'admin2' | 'admin3';
const sessions = {} as Record<Who, Session>;
const ids = {} as Record<Who, string>;
let seller: Session;
let sellerId: string;
let admin: Session;

const join = async (eventId: string, who: Who) => {
  const res = await request(app).post(`/api/events/${eventId}/waitlist`).set(sessions[who].headers);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return (res.body as { data: { id: string } }).data.id;
};
const book = (eventId: string, who: Who | 'seller', tickets = 1) =>
  request(app)
    .post(`/api/events/${eventId}/book`)
    .set(who === 'seller' ? seller.headers : sessions[who].headers)
    .send({ tickets });
const cancel = (bookingId: string) =>
  request(app).post(`/api/bookings/${bookingId}/cancel`).set(seller.headers);
const leave = (entryId: string, who: Who) =>
  request(app).delete(`/api/waitlist/${entryId}`).set(sessions[who].headers);
const addSeats = (eventId: string, seats: number) =>
  request(app).post(`/api/events/${eventId}/add-seats`).set(admin.headers).send({ seats });

/** status per person, for one event */
async function statuses(eventId: string): Promise<Partial<Record<Who, string>>> {
  const rows = await prisma.waitlistEntry.findMany({
    where: { eventId },
    orderBy: { seq: 'asc' },
  });
  const byId = Object.fromEntries(Object.entries(ids).map(([who, id]) => [id, who])) as Record<
    string,
    Who
  >;
  return Object.fromEntries(
    rows.map((row): [string, string] => [byId[row.userId] ?? row.userId, row.status]),
  );
}
const seatsOf = async (eventId: string) =>
  (await prisma.event.findUniqueOrThrow({ where: { id: eventId } })).seatsAvailable;
const availabilityRows = (eventId: string) =>
  prisma.notificationOutbox.findMany({ where: { eventId }, orderBy: { createdAt: 'asc' } });

/** A sold-out event whose seats the seller holds in one booking of `tickets`. */
async function soldOutEvent(tickets = 1, startsAt = inFuture(10 * 24 * 60 * MINUTE)) {
  const event = await createEvent(prisma, { seatsAvailable: 0, startsAt });
  const booking = await createConfirmedBooking(prisma, {
    userId: sellerId,
    eventId: event.id,
    tickets,
  });
  return { event, bookingId: booking.id };
}

beforeEach(async () => {
  await resetDatabase(prisma);
  clock.set(NOW);
  for (const who of ['ana', 'ben', 'cai', 'dev', 'admin1', 'admin2', 'admin3'] as Who[]) {
    const role = who.startsWith('admin') ? 'admin' : 'user';
    ids[who] = (await createUser(prisma, { email: `${who}@example.com`, role })).id;
    sessions[who] = await loginAs(app, `${who}@example.com`);
  }
  sellerId = (await createUser(prisma, { email: 'seller@example.com' })).id;
  seller = await loginAs(app, 'seller@example.com');
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  admin = await loginAs(app, 'admin@example.com');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('admins on the waitlist (AMB-36)', () => {
  it('an admin who joined first stays waiting; the customer behind is notified', async () => {
    const { event, bookingId } = await soldOutEvent();
    await join(event.id, 'admin1');
    await join(event.id, 'ana');

    await cancel(bookingId);
    await worker.tick();

    expect(await statuses(event.id)).toEqual({ admin1: 'waiting', ana: 'notified' });
  });

  it('several admins at the front never block customers, who go in FIFO order', async () => {
    const { event, bookingId } = await soldOutEvent();
    for (const who of ['admin1', 'admin2', 'ana', 'admin3', 'ben'] as Who[]) {
      await join(event.id, who);
    }

    await cancel(bookingId);
    await worker.tick();
    expect(await statuses(event.id)).toMatchObject({ ana: 'notified', ben: 'waiting' });

    clock.advanceSeconds(WINDOW / 1000);
    await worker.tick();
    expect(await statuses(event.id)).toEqual({
      admin1: 'waiting',
      admin2: 'waiting',
      ana: 'expired',
      admin3: 'waiting',
      ben: 'notified',
    });
  });

  it('with only admins waiting, nobody is notified and the seats stay on sale', async () => {
    const { event, bookingId } = await soldOutEvent();
    await join(event.id, 'admin1');
    await join(event.id, 'admin2');

    await cancel(bookingId);
    await worker.tick();

    expect(await statuses(event.id)).toEqual({ admin1: 'waiting', admin2: 'waiting' });
    expect(await prisma.waitlistWakeup.count()).toBe(0); // the signal was used up
    expect(await seatsOf(event.id)).toBe(1);
    expect((await book(event.id, 'dev')).status).toBe(201);
  });

  it('never creates an availability notification for an admin entry', async () => {
    const { event, bookingId } = await soldOutEvent(3);
    for (const who of ['admin1', 'ana', 'admin2', 'ben', 'admin3'] as Who[]) {
      await join(event.id, who);
    }
    await cancel(bookingId);
    await worker.tick();
    await addSeats(event.id, 2);
    for (let i = 0; i < 4; i += 1) {
      clock.advanceSeconds(WINDOW / 1000);
      await worker.tick();
    }

    const toAdmins = await prisma.notificationOutbox.count({
      where: { user: { role: 'admin' } },
    });
    const notifiedAdmins = await prisma.waitlistEntry.count({
      where: { user: { role: 'admin' }, notifiedAt: { not: null } },
    });
    expect(toAdmins).toBe(0);
    expect(notifiedAdmins).toBe(0);
    expect(await prisma.notificationOutbox.count()).toBe(2); // ana, then ben
  });
});

describe('FIFO notification, one customer at a time (BR-22, BR-24)', () => {
  it('notifies the first customer and queues the availability email in the same step', async () => {
    const { event, bookingId } = await soldOutEvent();
    const anas = await join(event.id, 'ana');
    await join(event.id, 'ben');
    await cancel(bookingId);
    clock.advanceSeconds(10);

    await worker.tick();

    const entry = await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: anas } });
    const notifiedAt = new Date(NOW.getTime() + 10_000);
    expect(entry).toMatchObject({
      status: 'notified',
      notifiedAt,
      notificationExpiresAt: new Date(notifiedAt.getTime() + WINDOW),
    });
    const rows = await availabilityRows(event.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: 'waitlist_tickets_available',
      userId: ids.ana,
      waitlistEntryId: anas,
      dedupeKey: `waitlist_available:${anas}`,
      nextAttemptAt: notifiedAt,
      // Delivery is the tick's last step, so the queued email has already gone out (fake sender).
      status: 'sent',
      attempts: 1,
    });
  });

  it('releasing three tickets still notifies only one customer', async () => {
    const { event, bookingId } = await soldOutEvent(3);
    for (const who of ['ana', 'ben', 'cai'] as Who[]) await join(event.id, who);

    await cancel(bookingId);
    await worker.tick();
    await worker.tick();

    expect(await statuses(event.id)).toEqual({ ana: 'notified', ben: 'waiting', cai: 'waiting' });
    expect(await seatsOf(event.id)).toBe(3);
  });

  it('moves on when the notified customer books, then when the next one leaves', async () => {
    const { event, bookingId } = await soldOutEvent(3);
    await join(event.id, 'ana');
    const bens = await join(event.id, 'ben');
    await join(event.id, 'cai');
    await cancel(bookingId);
    await worker.tick();

    expect((await book(event.id, 'ana')).status).toBe(201);
    await worker.tick();
    expect(await statuses(event.id)).toEqual({ ana: 'booked', ben: 'notified', cai: 'waiting' });

    expect((await leave(bens, 'ben')).status).toBe(204);
    await worker.tick();
    expect(await statuses(event.id)).toEqual({ ana: 'booked', ben: 'left', cai: 'notified' });
  });

  it('expires the window at exactly 30 minutes and notifies the next customer', async () => {
    const { event, bookingId } = await soldOutEvent();
    await join(event.id, 'ana');
    await join(event.id, 'ben');
    await cancel(bookingId);
    await worker.tick();

    clock.set(new Date(NOW.getTime() + WINDOW - 1));
    await worker.tick();
    expect(await statuses(event.id)).toEqual({ ana: 'notified', ben: 'waiting' });

    clock.set(new Date(NOW.getTime() + WINDOW));
    await worker.tick();
    expect(await statuses(event.id)).toEqual({ ana: 'expired', ben: 'notified' });
    const anas = await prisma.waitlistEntry.findFirstOrThrow({ where: { userId: ids.ana } });
    expect(anas.resolvedAt).toEqual(new Date(NOW.getTime() + WINDOW));
  });

  it('never changes seats when notifying, expiring or closing (BR-23)', async () => {
    const { event, bookingId } = await soldOutEvent(2);
    await join(event.id, 'ana');
    await join(event.id, 'ben');
    await cancel(bookingId);
    expect(await seatsOf(event.id)).toBe(2);

    await worker.tick();
    expect(await seatsOf(event.id)).toBe(2);
    clock.advanceSeconds(WINDOW / 1000);
    await worker.tick();
    expect(await seatsOf(event.id)).toBe(2);
    await prisma.event.update({ where: { id: event.id }, data: { deletedAt: clock.now() } });
    await worker.tick();
    expect(await seatsOf(event.id)).toBe(2);
    expect(await statuses(event.id)).toEqual({ ana: 'expired', ben: 'closed' });
  });

  it('notifies nobody when the seats are gone before the worker runs', async () => {
    const { event, bookingId } = await soldOutEvent();
    await join(event.id, 'ana');
    await cancel(bookingId);
    expect((await book(event.id, 'dev')).status).toBe(201);

    await worker.tick();

    expect(await statuses(event.id)).toEqual({ ana: 'waiting' });
    expect(await availabilityRows(event.id)).toEqual([]);
  });

  it('does not notify the next customer when the window ends with no seats left', async () => {
    const { event, bookingId } = await soldOutEvent();
    await join(event.id, 'ana');
    await join(event.id, 'ben');
    await cancel(bookingId);
    await worker.tick();
    expect((await book(event.id, 'dev')).status).toBe(201); // someone faster

    clock.advanceSeconds(WINDOW / 1000);
    await worker.tick();

    expect(await statuses(event.id)).toEqual({ ana: 'expired', ben: 'waiting' });
  });

  it('a notified customer who loses the race gets the normal 409 (EC-WL-20)', async () => {
    const { event, bookingId } = await soldOutEvent();
    await join(event.id, 'ana');
    await cancel(bookingId);
    await worker.tick();
    expect((await book(event.id, 'dev')).status).toBe(201);

    expectError(await book(event.id, 'ana'), 409, 'INSUFFICIENT_SEATS');
    expect(await statuses(event.id)).toEqual({ ana: 'notified' });
  });

  it('admin add-seats triggers processing (decision 2)', async () => {
    const event = await createEvent(prisma, { seatsAvailable: 0 });
    await join(event.id, 'ana');

    expect((await addSeats(event.id, 4)).status).toBe(200);
    await worker.tick();

    expect(await statuses(event.id)).toEqual({ ana: 'notified' });
  });

  it('caps the window at the event start (AMB-33)', async () => {
    const startsAt = inFuture(10 * MINUTE);
    const { event, bookingId } = await soldOutEvent(1, startsAt);
    await join(event.id, 'ana');
    await cancel(bookingId);

    await worker.tick();

    const entry = await prisma.waitlistEntry.findFirstOrThrow({ where: { userId: ids.ana } });
    expect(entry.notificationExpiresAt).toEqual(startsAt);
  });
});

describe('removed or started events (BR-22, FR-WL-06)', () => {
  it('closes active entries of a removed event and notifies nobody', async () => {
    const { event, bookingId } = await soldOutEvent();
    await join(event.id, 'ana');
    await join(event.id, 'admin1');
    await cancel(bookingId);
    expect((await request(app).delete(`/api/events/${event.id}`).set(admin.headers)).status).toBe(
      204,
    );

    await worker.tick();

    expect(await statuses(event.id)).toEqual({ ana: 'closed', admin1: 'closed' });
    expect(await availabilityRows(event.id)).toEqual([]);
  });

  it('closes a notified entry when the event starts', async () => {
    const startsAt = inFuture(10 * MINUTE);
    const { event, bookingId } = await soldOutEvent(1, startsAt);
    await join(event.id, 'ana');
    await join(event.id, 'ben');
    await cancel(bookingId);
    await worker.tick();

    clock.set(startsAt);
    await worker.tick();

    expect(await statuses(event.id)).toEqual({ ana: 'closed', ben: 'closed' });
  });
});
