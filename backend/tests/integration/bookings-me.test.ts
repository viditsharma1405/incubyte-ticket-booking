import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createSettableClock, createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { DAY, NOW, createEvent, inFuture } from '../helpers/events.js';
import { expectError } from '../helpers/http.js';

const prisma = createTestPrisma();
const clock = createSettableClock(NOW);
const app = createTestApp(prisma, { clock });

let user: Session;
let other: Session;
let admin: Session;

interface BookingBody {
  id: string;
  tickets: number;
  status: string;
  cancellable: boolean;
  event: { code: string; removed: boolean };
}
const book = async (eventId: string, tickets: number, session: Session = user) => {
  const res = await request(app)
    .post(`/api/events/${eventId}/book`)
    .set(session.headers)
    .send({ tickets });
  expect(res.status).toBe(201);
  return (res.body as { data: BookingBody }).data;
};
const myBookings = async (session: Session = user) => {
  const res = await request(app).get('/api/bookings/me').set('Cookie', session.headers.Cookie);
  expect(res.status).toBe(200);
  return (res.body as { data: BookingBody[] }).data;
};

beforeEach(async () => {
  await resetDatabase(prisma);
  clock.set(NOW);
  await createUser(prisma, { email: 'user@example.com' });
  await createUser(prisma, { email: 'other@example.com' });
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  user = await loginAs(app, 'user@example.com');
  other = await loginAs(app, 'other@example.com');
  admin = await loginAs(app, 'admin@example.com');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/bookings/me (FR-BKG-03, EC-ME-01..07)', () => {
  it('answers 200 with an empty list for a user without bookings (EC-ME-04)', async () => {
    await expect(myBookings()).resolves.toEqual([]);
  });

  it("lists only the caller's bookings, newest first, in the Booking shape (EC-ME-01/02)", async () => {
    const rock = await createEvent(prisma, { code: 'ROCK', ticketPrice: '12.50' });
    const jazz = await createEvent(prisma, { code: 'JAZZ' });
    const first = await book(rock.id, 2);
    clock.advanceSeconds(60);
    const second = await book(jazz.id, 1);
    await book(rock.id, 4, other);

    const list = await myBookings();

    expect(list.map((b) => b.id)).toEqual([second.id, first.id]);
    expect(list[1]).toEqual(first);
    expect(list[1]).toMatchObject({ tickets: 2, unitPrice: '12.50', totalPrice: '25.00' });
  });

  it('includes cancelled bookings with status cancelled and not cancellable (EC-ME-03)', async () => {
    const event = await createEvent(prisma);
    const booking = await book(event.id, 1);
    await prisma.booking.update({
      where: { id: booking.id },
      data: { status: 'cancelled', cancelledTickets: 1, cancelledAt: NOW },
    });

    expect(await myBookings()).toMatchObject([
      { id: booking.id, status: 'cancelled', cancellable: false, cancelledAt: NOW.toISOString() },
    ]);
  });

  it('includes bookings of past events, not cancellable (EC-ME-05)', async () => {
    const event = await createEvent(prisma, { startsAt: inFuture(DAY) });
    const booking = await book(event.id, 1);

    clock.set(inFuture(2 * DAY));
    const later = await loginAs(app, 'user@example.com'); // the first session expired after 1 h

    expect(await myBookings(later)).toMatchObject([
      { id: booking.id, status: 'confirmed', cancellable: false },
    ]);
  });

  it('keeps bookings of removed events, flagged removed and still cancellable before the start (EC-ME-07, ADR-006)', async () => {
    const event = await createEvent(prisma, { code: 'GONE-1' });
    const booking = await book(event.id, 3);

    expect((await request(app).delete(`/api/events/${event.id}`).set(admin.headers)).status).toBe(
      204,
    );

    expect(await myBookings()).toEqual([
      expect.objectContaining({
        id: booking.id,
        status: 'confirmed',
        cancellable: true,
        event: expect.objectContaining({ code: 'GONE-1', removed: true }) as unknown,
      }),
    ]);
  });

  it('shows admins only their own bookings too', async () => {
    const event = await createEvent(prisma);
    await book(event.id, 1);

    await expect(myBookings(admin)).resolves.toEqual([]);
  });

  it('rejects a request without a session with 401 (EC-ME-06)', async () => {
    expectError(await request(app).get('/api/bookings/me'), 401, 'UNAUTHENTICATED');
  });
});
