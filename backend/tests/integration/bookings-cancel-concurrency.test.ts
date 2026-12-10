import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createEvent } from '../helpers/events.js';

/*
 * Concurrent cancellations (Phase 6 prompt §4 Scenario C, EC-CAN-08/09). Seats must come back
 * exactly once per booking, and capacity (seats + confirmed tickets) must never change.
 */
const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => NOW } });
const BUYERS = 10;
const ROUNDS = 5;

let owner: Session;
let buyers: Session[];
let admin: Session;

const book = async (eventId: string, tickets: number, session: Session = owner) => {
  const res = await request(app)
    .post(`/api/events/${eventId}/book`)
    .set(session.headers)
    .send({ tickets });
  expect(res.status).toBe(201);
  return (res.body as { data: { id: string } }).data.id;
};
const cancel = (bookingId: string, session: Session = owner) =>
  request(app).post(`/api/bookings/${bookingId}/cancel`).set(session.headers);
const statuses = (results: { status: number }[]) =>
  results.map((res) => res.status).sort((a, b) => a - b);

async function capacityOf(eventId: string) {
  const event = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
  const { _sum } = await prisma.booking.aggregate({
    _sum: { tickets: true },
    where: { eventId, status: 'confirmed' },
  });
  return { seats: event.seatsAvailable, capacity: event.seatsAvailable + (_sum.tickets ?? 0) };
}

beforeAll(async () => {
  await resetDatabase(prisma);
  await createUser(prisma, { email: 'owner@example.com' });
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  for (let i = 0; i < BUYERS; i += 1) await createUser(prisma, { email: `buyer${i}@example.com` });
  owner = await loginAs(app, 'owner@example.com');
  admin = await loginAs(app, 'admin@example.com');
  buyers = await Promise.all(
    Array.from({ length: BUYERS }, (_, i) => loginAs(app, `buyer${i}@example.com`)),
  );
});

beforeEach(async () => {
  await prisma.booking.deleteMany();
  await prisma.event.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('concurrent cancellations restore seats exactly once (ADR-003)', () => {
  it('Scenario C: two cancels of the same booking -> one 200, one 409, seats restored once', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const event = await createEvent(prisma, { seatsAvailable: 10 });
      const bookingId = await book(event.id, 4);

      const results = await Promise.all([cancel(bookingId), cancel(bookingId)]);

      expect(statuses(results)).toEqual([200, 409]);
      expect(results.find((res) => res.status === 409)?.body).toMatchObject({
        error: { code: 'BOOKING_ALREADY_CANCELLED' },
      });
      await expect(capacityOf(event.id)).resolves.toEqual({ seats: 10, capacity: 10 });
    }
  });

  it('ten cancels of the same booking -> exactly one succeeds', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const event = await createEvent(prisma, { seatsAvailable: 10 });
      const bookingId = await book(event.id, 3);

      const results = await Promise.all(Array.from({ length: 10 }, () => cancel(bookingId)));

      expect(statuses(results)).toEqual([200, ...Array<number>(9).fill(409)]);
      await expect(capacityOf(event.id)).resolves.toEqual({ seats: 10, capacity: 10 });
    }
  });

  it('cancels of different bookings of one event all succeed and each returns its seats', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const event = await createEvent(prisma, { seatsAvailable: 30 });
      const ids = await Promise.all(buyers.map((buyer, i) => book(event.id, (i % 3) + 1, buyer)));

      const results = await Promise.all(ids.map((id, i) => cancel(id, buyers[i])));

      expect(statuses(results)).toEqual(Array<number>(BUYERS).fill(200));
      await expect(capacityOf(event.id)).resolves.toEqual({ seats: 30, capacity: 30 });
    }
  });

  it('a cancel racing new bookings on a sold-out event keeps capacity constant (EC-CAN-09)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const event = await createEvent(prisma, { seatsAvailable: 5 });
      const bookingId = await book(event.id, 5); // sold out

      const [cancelled, ...bookings] = await Promise.all([
        cancel(bookingId),
        ...buyers.map((buyer) =>
          request(app).post(`/api/events/${event.id}/book`).set(buyer.headers).send({ tickets: 1 }),
        ),
      ]);

      expect(cancelled?.status).toBe(200);
      const succeeded = bookings.filter((res) => res.status === 201).length;
      expect(succeeded).toBeLessThanOrEqual(5);
      expect(bookings.every((res) => [201, 409].includes(res.status))).toBe(true);
      await expect(capacityOf(event.id)).resolves.toEqual({ seats: 5 - succeeded, capacity: 5 });
    }
  });

  it('a cancel racing the admin deleting the event: the cancel succeeds either way (ADR-006)', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const event = await createEvent(prisma, { seatsAvailable: 10 });
      const bookingId = await book(event.id, 2);

      const [cancelled, deleted] = await Promise.all([
        cancel(bookingId),
        request(app).delete(`/api/events/${event.id}`).set(admin.headers),
      ]);

      expect([cancelled?.status, deleted?.status]).toEqual([200, 204]);
      await expect(capacityOf(event.id)).resolves.toEqual({ seats: 10, capacity: 10 });
    }
  });
});
