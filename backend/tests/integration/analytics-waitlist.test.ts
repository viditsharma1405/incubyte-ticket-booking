import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { NotificationStatus, WaitlistStatus } from '../../src/generated/prisma/enums.js';
import { ANALYTICS_NOW } from '../helpers/analytics.js';
import { createTestApp } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { createEvent } from '../helpers/events.js';

/** GET /api/admin/analytics/waitlist (FR-AN-06, AMB-40): customer demand; admins separate. */
const prisma = createTestPrisma();
const app = createTestApp(prisma, { clock: { now: () => ANALYTICS_NOW } });
const DEC_1_10 = { from: '2026-12-01', to: '2026-12-10' };

let admin: Session;

async function waitlist(query: Record<string, string>) {
  const res = await request(app)
    .get('/api/admin/analytics/waitlist')
    .query(query)
    .set(admin.headers);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: unknown }).data;
}

/** India date and time, written as UTC (India is UTC+05:30). */
const ist = (date: string, time = '12:00') =>
  new Date(new Date(`${date}T${time}:00.000+05:30`).getTime());

let entryCounter = 0;
async function entry(
  eventId: string,
  userId: string,
  status: WaitlistStatus,
  joined: string,
  notified: string | null = null,
  email: NotificationStatus | null = null,
) {
  const notifiedAt = notified === null ? null : ist(notified);
  const row = await prisma.waitlistEntry.create({
    data: {
      eventId,
      userId,
      status,
      joinedAt: ist(joined),
      notifiedAt,
      notificationExpiresAt: notifiedAt && new Date(notifiedAt.getTime() + 30 * 60_000),
      resolvedAt:
        status === 'waiting' || status === 'notified' ? null : (notifiedAt ?? ist(joined, '13:00')),
    },
  });
  if (email !== null) {
    entryCounter += 1;
    await prisma.notificationOutbox.create({
      data: {
        kind: 'waitlist_tickets_available',
        userId,
        eventId,
        waitlistEntryId: row.id,
        dedupeKey: `analytics-test-${entryCounter}`,
        payload: {},
        status: email,
        nextAttemptAt: notifiedAt!,
        sentAt: email === 'sent' ? notifiedAt : null,
        skipReason: email === 'skipped' ? 'no_seats' : null,
        attempts: email === 'pending' ? 0 : 1,
      },
    });
  }
  return row;
}

let W: { id: string; venueId: string };
let W2: { id: string; venueId: string };

beforeEach(async () => {
  await resetDatabase(prisma);
  const adminUser = await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  admin = await loginAs(app, 'admin@example.com');
  const c = await Promise.all(
    [1, 2, 3, 4, 5].map((n) => createUser(prisma, { email: `c${n}@example.com` })),
  );
  W = await createEvent(prisma, { name: 'Waitlisted', seatsAvailable: 0 });
  W2 = await createEvent(prisma, { name: 'Other', seatsAvailable: 0 });

  await entry(W.id, c[0]!.id, 'booked', '2026-12-02', '2026-12-03', 'sent'); // joined, sent, booked
  await entry(W.id, c[1]!.id, 'expired', '2026-12-02', '2026-12-04', 'sent'); // joined, sent, expired
  await entry(W.id, c[2]!.id, 'booked', '2026-12-05', '2026-12-06', 'skipped'); // joined; email not sent
  await entry(W.id, c[3]!.id, 'waiting', '2026-12-06'); // joined, waiting
  await entry(W.id, c[4]!.id, 'expired', '2026-12-07', '2026-12-08', 'failed'); // joined, expired, not sent
  await entry(W.id, adminUser.id, 'waiting', '2026-12-03'); // admin: never customer demand
  await entry(W.id, c[1]!.id, 'booked', '2026-11-25', '2026-11-28', 'sent'); // before the range
  await entry(W2.id, c[0]!.id, 'waiting', '2026-11-20'); // waiting now, joined before the range
  await entry(W2.id, adminUser.id, 'left', '2026-12-09'); // admin, other event
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/admin/analytics/waitlist', () => {
  it('counts customer entries only and reports admin entries separately (EC-AN-14)', async () => {
    expect(await waitlist(DEC_1_10)).toEqual({
      range: { ...DEC_1_10, timeZone: 'Asia/Kolkata' },
      customers: {
        joined: 5, // c1-c5 on W; the 25 Nov and 20 Nov entries are outside the range
        notificationsSent: 2, // c1, c2 (c3 skipped, c5 failed)
        bookedAfterNotification: 1, // c1 (c3 booked, but its email was never sent)
        windowsExpired: 2, // c2, c5
        currentlyWaiting: 2, // c4 on W, c1 on W2 (a snapshot; the range does not apply)
        conversionRate: 50, // 1 / 2
      },
      admins: { joined: 2 },
    });
  });

  it('applies the event and venue filters', async () => {
    expect(await waitlist({ ...DEC_1_10, eventId: W2.id })).toMatchObject({
      customers: {
        joined: 0,
        notificationsSent: 0,
        bookedAfterNotification: 0,
        windowsExpired: 0,
        currentlyWaiting: 1,
        conversionRate: null, // EC-AN-15: nothing sent
      },
      admins: { joined: 1 },
    });
    expect(await waitlist({ ...DEC_1_10, venueId: W.venueId })).toMatchObject({
      customers: { joined: 5, notificationsSent: 2, currentlyWaiting: 1 },
      admins: { joined: 1 },
    });
  });

  it('uses notified_at for notifications and joined_at for joins', async () => {
    // 3 Dec only: c1 notified that day; the admin joined that day; no customer joined.
    expect(await waitlist({ from: '2026-12-03', to: '2026-12-03' })).toMatchObject({
      customers: {
        joined: 0,
        notificationsSent: 1,
        bookedAfterNotification: 1,
        windowsExpired: 0,
        conversionRate: 100,
      },
      admins: { joined: 1 },
    });
  });

  it('counts an entry whose role changed by the account’s current role', async () => {
    await prisma.user.update({ where: { email: 'c4@example.com' }, data: { role: 'admin' } });
    expect(await waitlist(DEC_1_10)).toMatchObject({
      customers: { joined: 4, currentlyWaiting: 1 },
      admins: { joined: 3 },
    });
  });
});
