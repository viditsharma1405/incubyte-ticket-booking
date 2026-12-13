import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createSettableClock, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, expectSqlState, resetDatabase } from '../helpers/database.js';
import { NOW, capacityOf, createEvent, inFuture } from '../helpers/events.js';
import { expectError } from '../helpers/http.js';

/* Partial cancellation (ADR-027, FR-BKG-09/10, EC-PC-01…10). */
const prisma = createTestPrisma();
const clock = createSettableClock(NOW);
const app = createTestApp(prisma, { clock, config: { MAX_TICKETS_PER_BOOKING: '10' } });
const HALF_HOUR = 30 * 60 * 1000;

let owner: Session;
let other: Session;
let event: Awaited<ReturnType<typeof createEvent>>;
let bookingId: string;

const cancel = (body?: unknown, session: Session = owner, id = bookingId) => {
  const req = request(app).post(`/api/bookings/${id}/cancel`).set(session.headers);
  return body === undefined ? req : req.send(body as object);
};
const seats = async () =>
  (await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).seatsAvailable;
const stored = () =>
  prisma.$queryRaw<{ status: string; cancelled_tickets: number; cancelled_at: Date | null }[]>`
    SELECT status::text AS status, cancelled_tickets, cancelled_at
      FROM bookings WHERE id = ${bookingId}::uuid`.then((rows) => rows[0]!);
const history = () =>
  prisma.$queryRaw<{ tickets: number; cancelled_at: Date }[]>`
    SELECT tickets, cancelled_at FROM booking_cancellations
     WHERE booking_id = ${bookingId}::uuid ORDER BY cancelled_at`;

beforeEach(async () => {
  await resetDatabase(prisma);
  clock.set(NOW);
  await createUser(prisma, { email: 'owner@example.com' });
  await createUser(prisma, { email: 'other@example.com' });
  owner = await loginAs(app, 'owner@example.com');
  other = await loginAs(app, 'other@example.com');
  event = await createEvent(prisma, {
    code: 'ROCK',
    seatsAvailable: 10,
    ticketPrice: '49.99',
    startsAt: inFuture(HALF_HOUR),
  });
  const res = await request(app)
    .post(`/api/events/${event.id}/book`)
    .set(owner.headers)
    .send({ tickets: 5 });
  bookingId = (res.body as { data: { id: string } }).data.id;
  expect(await seats()).toBe(5);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /api/bookings/:id/cancel with { tickets } (FR-BKG-09)', () => {
  it('cancels 2 of 5: still confirmed, 3 left, seats +2, one history row (EC-PC-01)', async () => {
    clock.advanceSeconds(60);

    const res = await cancel({ tickets: 2 });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      data: {
        id: bookingId,
        tickets: 5,
        unitPrice: '49.99',
        totalPrice: '249.95',
        status: 'confirmed',
        cancelledAt: null,
        cancellable: true,
        cancelledTickets: 2,
        confirmedTickets: 3,
        confirmedTotal: '149.97',
        cancellations: [
          {
            tickets: 2,
            value: '99.98',
            cancelledAt: new Date(NOW.getTime() + 60_000).toISOString(),
          },
        ],
      },
    });
    await expect(seats()).resolves.toBe(7);
    await expect(stored()).resolves.toEqual({
      status: 'confirmed',
      cancelled_tickets: 2,
      cancelled_at: null,
    });
    await expect(history()).resolves.toEqual([
      { tickets: 2, cancelled_at: new Date(NOW.getTime() + 60_000) },
    ]);
  });

  it('cancelling the remaining 3 later cancels the booking (EC-PC-02)', async () => {
    await cancel({ tickets: 2 });
    clock.advanceSeconds(120);

    const res = await cancel({ tickets: 3 });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      data: {
        status: 'cancelled',
        cancelledAt: new Date(NOW.getTime() + 120_000).toISOString(),
        cancellable: false,
        cancelledTickets: 5,
        confirmedTickets: 0,
        confirmedTotal: '0.00',
        cancellations: [
          { tickets: 2, value: '99.98' },
          { tickets: 3, value: '149.97' },
        ],
      },
    });
    await expect(seats()).resolves.toBe(10);
    expect(await history()).toHaveLength(2);
  });

  it.each([
    ['no body', undefined],
    ['an empty body', {}],
  ])('with %s, cancels every remaining ticket (EC-PC-03, AMB-46)', async (_label, body) => {
    await cancel({ tickets: 1 });

    const res = await cancel(body);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      data: { status: 'cancelled', cancelledTickets: 5, confirmedTickets: 0 },
    });
    await expect(seats()).resolves.toBe(10);
    expect((await history()).map((row) => row.tickets)).toEqual([1, 4]);
  });

  it('records a whole cancellation in the history too', async () => {
    await cancel();
    expect((await history()).map((row) => row.tickets)).toEqual([5]);
  });

  it.each([
    ['zero', 0],
    ['negative', -1],
    ['a decimal', 1.5],
    ['a string', '2'],
    ['above MAX_TICKETS_PER_BOOKING', 11],
  ])('rejects %s with 400 and changes nothing (EC-PC-04)', async (_label, tickets) => {
    const res = await cancel({ tickets });

    expectError(res, 400, 'VALIDATION_ERROR');
    await expect(seats()).resolves.toBe(5);
    expect(await history()).toEqual([]);
  });

  it('refuses more tickets than are still confirmed with 409 TOO_MANY_TICKETS (EC-PC-05)', async () => {
    await cancel({ tickets: 3 });

    const res = await cancel({ tickets: 3 });

    expectError(res, 409, 'TOO_MANY_TICKETS');
    expect((res.body as { error: { message: string } }).error.message).toBe(
      'Only 2 tickets on this booking can be cancelled.',
    );
    await expect(seats()).resolves.toBe(8);
    expect(await history()).toHaveLength(1);
  });

  it('keeps the owner, cancelled and started rules (EC-PC-06)', async () => {
    expectError(await cancel({ tickets: 1 }, other), 403, 'NOT_BOOKING_OWNER');

    clock.set(new Date(event.startsAt.getTime()));
    expectError(await cancel({ tickets: 1 }), 409, 'EVENT_STARTED');

    clock.set(NOW);
    await cancel();
    expectError(await cancel({ tickets: 1 }), 409, 'BOOKING_ALREADY_CANCELLED');
    await expect(seats()).resolves.toBe(10);
  });

  it('allows a partial cancel of a removed event before it starts (EC-PC-09, ADR-006)', async () => {
    await prisma.event.update({ where: { id: event.id }, data: { deletedAt: NOW } });

    const res = await cancel({ tickets: 2 });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ data: { confirmedTickets: 3, event: { removed: true } } });
  });

  it('wakes the waitlist like any cancellation (EC-PC-08)', async () => {
    await cancel({ tickets: 1 });

    const wakeups = await prisma.waitlistWakeup.findMany({
      select: { eventId: true, reason: true },
    });
    expect(wakeups).toEqual([{ eventId: event.id, reason: 'seats_released' }]);
  });

  it('keeps capacity (seats + confirmed tickets) unchanged', async () => {
    const before = await capacityOf(prisma, event.id);
    await cancel({ tickets: 2 });
    await expect(capacityOf(prisma, event.id)).resolves.toEqual({
      seats: 7,
      capacity: before.capacity,
    });
  });

  it('lists the partly cancelled booking in My Bookings', async () => {
    await cancel({ tickets: 2 });

    const res = await request(app).get('/api/bookings/me').set(owner.headers);

    expect(res.body).toMatchObject({
      data: [{ id: bookingId, status: 'confirmed', cancelledTickets: 2, confirmedTickets: 3 }],
    });
  });

  it('shows an untouched booking with no cancellations', async () => {
    const res = await request(app).get('/api/bookings/me').set(owner.headers);

    expect(res.body).toMatchObject({
      data: [
        { cancelledTickets: 0, confirmedTickets: 5, confirmedTotal: '249.95', cancellations: [] },
      ],
    });
  });
});

describe('concurrent partial cancels (EC-PC-07)', () => {
  it('two parallel cancels of 3 on a booking of 5: one 200, one 409, seats +3 once', async () => {
    const results = await Promise.all([cancel({ tickets: 3 }), cancel({ tickets: 3 })]);

    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    await expect(seats()).resolves.toBe(8);
    await expect(stored()).resolves.toMatchObject({ status: 'confirmed', cancelled_tickets: 3 });
    expect(await history()).toHaveLength(1);
  });

  it('five parallel cancels of 1 then 1 more: exactly five succeed', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => cancel({ tickets: 1 })));

    expect(results.filter((res) => res.status === 200)).toHaveLength(5);
    await expect(seats()).resolves.toBe(10);
    await expect(stored()).resolves.toMatchObject({ status: 'cancelled', cancelled_tickets: 5 });
    expect(await history()).toHaveLength(5);
  });
});

describe('database rules (EC-PC-10)', () => {
  it('rejects cancelled_tickets above tickets', async () => {
    await expectSqlState(
      prisma.$executeRaw`UPDATE bookings SET cancelled_tickets = 6 WHERE id = ${bookingId}::uuid`,
      '23514',
    );
  });

  it('rejects a cancelled status while tickets remain, and the reverse', async () => {
    await expectSqlState(
      prisma.$executeRaw`UPDATE bookings SET status = 'cancelled', cancelled_at = now(),
                                cancelled_tickets = 4 WHERE id = ${bookingId}::uuid`,
      '23514',
    );
    await expectSqlState(
      prisma.$executeRaw`UPDATE bookings SET cancelled_tickets = 5 WHERE id = ${bookingId}::uuid`,
      '23514',
    );
  });

  it('rejects a history row with no tickets or an unknown booking', async () => {
    await expectSqlState(
      prisma.$executeRaw`INSERT INTO booking_cancellations (booking_id, tickets, cancelled_at)
                         VALUES (${bookingId}::uuid, 0, now())`,
      '23514',
    );
    await expectSqlState(
      prisma.$executeRaw`INSERT INTO booking_cancellations (booking_id, tickets, cancelled_at)
                         VALUES ('6f1c0f4e-3a52-4c55-9d5e-2b8a7c9d0e1f', 1, now())`,
      '23503',
    );
  });
});
