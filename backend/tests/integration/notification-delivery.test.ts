import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createSettableClock, createTestApp, TEST_ORIGIN } from '../helpers/app.js';
import { createUser, loginAs, type Session } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';
import { NOW, createEvent } from '../helpers/events.js';
import { createFakeSender, createRecordingLogger, createTestWorker } from '../helpers/worker.js';

/*
 * Delivery of the availability email through the outbox (ADR-023, FR-NTF-01/02). The provider
 * is a fake: no real email is sent. The email is advisory: its failure never changes a booking,
 * a seat count or the notification window.
 */
const prisma = createTestPrisma();
const clock = createSettableClock(NOW);
const app = createTestApp(prisma, { clock });
const MINUTE = 60_000;

let anaId: string;
let ben: Session;
let ana: Session;
let admin: Session;
let event: Awaited<ReturnType<typeof createEvent>>;

const outboxRows = () => prisma.notificationOutbox.findMany({ orderBy: { createdAt: 'asc' } });
const onlyRow = async () => (await outboxRows())[0]!;
const attemptsOf = (outboxId: string) =>
  prisma.notificationAttempt.findMany({ where: { outboxId }, orderBy: { attemptNo: 'asc' } });

/** Ana is first in the queue for an event with one free seat and a pending wake-up. */
async function anaIsNext() {
  event = await createEvent(prisma, { seatsAvailable: 1 });
  await prisma.waitlistEntry.create({ data: { eventId: event.id, userId: anaId, joinedAt: NOW } });
  await prisma.waitlistWakeup.create({
    data: { eventId: event.id, requestedAt: NOW, reason: 'seats_released' },
  });
}

beforeEach(async () => {
  await resetDatabase(prisma);
  clock.set(NOW);
  anaId = (await createUser(prisma, { email: 'ana@example.com', name: 'Ana Quill' })).id;
  await createUser(prisma, { email: 'ben@example.com' });
  await createUser(prisma, { email: 'admin@example.com', role: 'admin' });
  ana = await loginAs(app, 'ana@example.com');
  ben = await loginAs(app, 'ben@example.com');
  admin = await loginAs(app, 'admin@example.com');
  await anaIsNext();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('a successful send', () => {
  it('sends once, keyed by the outbox id, and records the attempt', async () => {
    const fake = createFakeSender();
    const worker = createTestWorker(prisma, { clock, sender: fake.sender });

    await worker.tick();
    await worker.tick();

    const row = await onlyRow();
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]!.idempotencyKey).toBe(row.id);
    expect(fake.sent[0]!.message.to).toBe('ana@example.com');
    expect(fake.sent[0]!.message.subject).toContain(event.name);
    expect(fake.sent[0]!.message.text).toContain(`${TEST_ORIGIN}/events/${event.id}`);
    expect(row).toMatchObject({
      status: 'sent',
      attempts: 1,
      sentAt: NOW,
      providerMessageId: 'msg-1',
      lockedUntil: null,
    });
    expect(await attemptsOf(row.id)).toMatchObject([
      { attemptNo: 1, outcome: 'sent', providerMessageId: 'msg-1', httpStatus: null },
    ]);
  });
});

describe('retries (ADR-023)', () => {
  it('backs off after a retryable answer, then sends on a later tick', async () => {
    const fake = createFakeSender();
    fake.willAnswer({ ok: false, retryable: true, code: 'rate_limited', httpStatus: 429 });
    const worker = createTestWorker(prisma, { clock, sender: fake.sender });

    await worker.tick();
    const waiting = await onlyRow();
    expect(waiting).toMatchObject({
      status: 'pending',
      attempts: 1,
      lastErrorCode: 'rate_limited',
    });
    // 60 s base, +/- 20 % jitter.
    const delay = waiting.nextAttemptAt.getTime() - NOW.getTime();
    expect(delay).toBeGreaterThanOrEqual(48_000);
    expect(delay).toBeLessThanOrEqual(72_000);

    clock.set(new Date(waiting.nextAttemptAt.getTime() - 1));
    await worker.tick();
    expect(fake.sent).toHaveLength(1);

    clock.set(waiting.nextAttemptAt);
    await worker.tick();
    const sent = await onlyRow();
    expect(sent).toMatchObject({ status: 'sent', attempts: 2 });
    expect(fake.sent.map((s) => s.idempotencyKey)).toEqual([sent.id, sent.id]);
    expect(await attemptsOf(sent.id)).toMatchObject([
      { attemptNo: 1, outcome: 'retryable_error', errorCode: 'rate_limited', httpStatus: 429 },
      { attemptNo: 2, outcome: 'sent' },
    ]);
  });

  it('treats a thrown error as retryable and never stores its message', async () => {
    const fake = createFakeSender();
    fake.willAnswer(new Error('socket hang up while sending to ana@example.com'));
    const worker = createTestWorker(prisma, { clock, sender: fake.sender });

    await expect(worker.tick()).resolves.toBeUndefined();

    const row = await onlyRow();
    expect(row).toMatchObject({ status: 'pending', attempts: 1, lastErrorCode: 'send_error' });
    expect(JSON.stringify(await attemptsOf(row.id))).not.toContain('ana@example.com');
  });

  it('gives up on a send that takes longer than EMAIL_SEND_TIMEOUT_MS', async () => {
    const worker = createTestWorker(prisma, {
      clock,
      sender: { send: () => new Promise(() => undefined) },
      config: { EMAIL_SEND_TIMEOUT_MS: '50' },
    });

    await worker.tick();

    expect(await onlyRow()).toMatchObject({
      status: 'pending',
      attempts: 1,
      lastErrorCode: 'timeout',
    });
  });

  it('marks a permanent failure failed and never retries it', async () => {
    const fake = createFakeSender();
    fake.willAnswer({ ok: false, retryable: false, code: 'validation_error', httpStatus: 422 });
    const worker = createTestWorker(prisma, { clock, sender: fake.sender });

    await worker.tick();
    clock.advanceSeconds(24 * 60 * 60);
    await worker.tick();

    const row = await onlyRow();
    expect(fake.sent).toHaveLength(1);
    expect(row).toMatchObject({ status: 'failed', attempts: 1, lastErrorCode: 'validation_error' });
    expect(await attemptsOf(row.id)).toMatchObject([
      { outcome: 'permanent_error', httpStatus: 422 },
    ]);
  });

  it('fails after NOTIFICATION_MAX_ATTEMPTS retryable answers', async () => {
    const fake = createFakeSender();
    const busy = { ok: false, retryable: true, code: 'server_error', httpStatus: 503 } as const;
    fake.willAnswer(busy, busy, busy);
    const worker = createTestWorker(prisma, {
      clock,
      sender: fake.sender,
      config: { NOTIFICATION_MAX_ATTEMPTS: '2' },
    });

    // 3-minute steps: past each backoff (<= 144 s) but well inside the 30-minute window.
    for (let i = 0; i < 4; i += 1) {
      await worker.tick();
      clock.advanceSeconds(3 * 60);
    }

    expect(fake.sent).toHaveLength(2);
    expect(await onlyRow()).toMatchObject({ status: 'failed', attempts: 2 });
  });

  it('a failed email does not extend the window; the next customer still gets a turn', async () => {
    await prisma.waitlistEntry.create({
      data: {
        eventId: event.id,
        userId: (await prisma.user.findFirstOrThrow({ where: { email: 'ben@example.com' } })).id,
        joinedAt: NOW,
      },
    });
    const fake = createFakeSender();
    fake.willAnswer({ ok: false, retryable: false, code: 'validation_error', httpStatus: 422 });
    const worker = createTestWorker(prisma, { clock, sender: fake.sender });

    await worker.tick();
    const anas = await prisma.waitlistEntry.findFirstOrThrow({ where: { userId: anaId } });
    expect(anas.notificationExpiresAt).toEqual(new Date(NOW.getTime() + 30 * MINUTE));

    clock.advanceSeconds(30 * 60);
    await worker.tick();

    expect(fake.sent.map((s) => s.message.to)).toEqual(['ana@example.com', 'ben@example.com']);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).seatsAvailable).toBe(
      1,
    );
  });
});

describe('rechecks before sending (AMB-37)', () => {
  /** First attempt fails with a retryable answer, so the row is sent again later. */
  async function firstAttemptFails() {
    const fake = createFakeSender();
    fake.willAnswer({ ok: false, retryable: true, code: 'rate_limited', httpStatus: 429 });
    const worker = createTestWorker(prisma, { clock, sender: fake.sender });
    await worker.tick();
    return { fake, worker };
  }
  async function retry(worker: { tick(): Promise<void> }) {
    clock.advanceSeconds(5 * 60);
    await worker.tick();
  }
  const anasRow = () => prisma.notificationOutbox.findFirstOrThrow({ where: { userId: anaId } });

  it('skips when the customer left the waitlist', async () => {
    const { fake, worker } = await firstAttemptFails();
    const entry = await prisma.waitlistEntry.findFirstOrThrow({ where: { userId: anaId } });
    expect((await request(app).delete(`/api/waitlist/${entry.id}`).set(ana.headers)).status).toBe(
      204,
    );

    await retry(worker);

    expect(fake.sent).toHaveLength(1);
    const row = await anasRow();
    expect(row).toMatchObject({ status: 'skipped', skipReason: 'window_closed', attempts: 2 });
    expect(await attemptsOf(row.id)).toMatchObject([
      { outcome: 'retryable_error' },
      { outcome: 'skipped', errorCode: 'window_closed' },
    ]);
  });

  it('skips when the window has ended', async () => {
    const { fake, worker } = await firstAttemptFails();
    clock.advanceSeconds(30 * 60);
    await worker.tick();
    expect(fake.sent).toHaveLength(1);
    expect(await anasRow()).toMatchObject({ status: 'skipped', skipReason: 'window_closed' });
  });

  it('skips when the account is no longer a customer', async () => {
    const { fake, worker } = await firstAttemptFails();
    await prisma.user.update({ where: { id: anaId }, data: { role: 'admin' } });
    await retry(worker);
    expect(fake.sent).toHaveLength(1);
    expect(await anasRow()).toMatchObject({ status: 'skipped', skipReason: 'not_customer' });
  });

  it('skips when the event was removed', async () => {
    const { fake, worker } = await firstAttemptFails();
    expect((await request(app).delete(`/api/events/${event.id}`).set(admin.headers)).status).toBe(
      204,
    );
    await retry(worker);
    expect(fake.sent).toHaveLength(1);
    expect(await anasRow()).toMatchObject({ status: 'skipped', skipReason: 'event_unavailable' });
  });

  it('skips when the seats are gone, and the window stays open', async () => {
    const { fake, worker } = await firstAttemptFails();
    const booked = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set(ben.headers)
      .send({ tickets: 1 });
    expect(booked.status).toBe(201);

    await retry(worker);

    expect(fake.sent).toHaveLength(1);
    expect(await anasRow()).toMatchObject({ status: 'skipped', skipReason: 'no_seats' });
    const entry = await prisma.waitlistEntry.findFirstOrThrow({ where: { userId: anaId } });
    expect(entry.status).toBe('notified');
  });
});

describe('leases (ADR-023)', () => {
  async function queuedRow() {
    await createTestWorker(prisma, {
      clock,
      sender: { send: () => Promise.reject(new Error('not now')) },
      config: { NOTIFICATION_MAX_ATTEMPTS: '3' },
    }).tick();
    return onlyRow();
  }

  it('takes back a row whose sender died mid-send once the lease has expired', async () => {
    const row = await queuedRow();
    await prisma.notificationOutbox.update({
      where: { id: row.id },
      data: { status: 'sending', lockedUntil: new Date(NOW.getTime() - 1) },
    });
    const fake = createFakeSender();

    await createTestWorker(prisma, { clock, sender: fake.sender }).tick();

    expect(fake.sent).toHaveLength(1);
    expect(await onlyRow()).toMatchObject({ status: 'sent', attempts: 2 });
  });

  it('leaves a row alone while another worker holds its lease', async () => {
    const row = await queuedRow();
    await prisma.notificationOutbox.update({
      where: { id: row.id },
      data: { status: 'sending', lockedUntil: new Date(NOW.getTime() + MINUTE) },
    });
    const fake = createFakeSender();

    await createTestWorker(prisma, { clock, sender: fake.sender }).tick();

    expect(fake.sent).toHaveLength(0);
    expect(await onlyRow()).toMatchObject({ status: 'sending', attempts: 1 });
  });

  it('fails an expired lease that has used up its attempts', async () => {
    const row = await queuedRow();
    await prisma.notificationOutbox.update({
      where: { id: row.id },
      data: { status: 'sending', attempts: 3, lockedUntil: new Date(NOW.getTime() - 1) },
    });
    const fake = createFakeSender();

    await createTestWorker(prisma, {
      clock,
      sender: fake.sender,
      config: { NOTIFICATION_MAX_ATTEMPTS: '3' },
    }).tick();

    expect(fake.sent).toHaveLength(0);
    expect(await onlyRow()).toMatchObject({
      status: 'failed',
      lockedUntil: null,
      lastErrorCode: 'lease_expired',
    });
  });

  it('two workers ticking at once send the email exactly once', async () => {
    const fake = createFakeSender();
    const first = createTestWorker(prisma, { clock, sender: fake.sender });
    const second = createTestWorker(prisma, { clock, sender: fake.sender });

    await Promise.all([first.tick(), second.tick(), first.tick(), second.tick()]);

    expect(fake.sent).toHaveLength(1);
    expect(await onlyRow()).toMatchObject({ status: 'sent', attempts: 1 });
  });
});

describe('safety', () => {
  it('never logs the address, the name or the email body', async () => {
    const { logger, lines } = createRecordingLogger();
    const worker = createTestWorker(prisma, {
      clock,
      logger,
      sender: { send: () => Promise.reject(new Error('refused for ana@example.com, Ana Quill')) },
    });

    await worker.tick();
    clock.advanceSeconds(10 * 60);
    await worker.tick();

    const logged = lines.join('\n');
    expect(lines.length).toBeGreaterThan(0);
    expect(logged).not.toContain('ana@example.com');
    expect(logged).not.toContain('Ana Quill');
    expect(logged).not.toContain(event.name);
  });

  it('spaces sends by RESEND_MAX_PER_SECOND', async () => {
    const second = await createEvent(prisma, { seatsAvailable: 1 });
    await prisma.waitlistEntry.create({
      data: { eventId: second.id, userId: anaId, joinedAt: NOW },
    });
    await prisma.waitlistWakeup.create({
      data: { eventId: second.id, requestedAt: NOW, reason: 'seats_added' },
    });
    const fake = createFakeSender();
    const worker = createTestWorker(prisma, {
      clock,
      sender: fake.sender,
      config: { RESEND_MAX_PER_SECOND: '4' },
    });

    const started = performance.now();
    await worker.tick();

    expect(fake.sent).toHaveLength(2);
    expect(performance.now() - started).toBeGreaterThanOrEqual(240);
  });
});
