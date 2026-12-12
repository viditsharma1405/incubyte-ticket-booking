import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPrisma, expectSqlState, resetDatabase } from '../helpers/database.js';

/**
 * The V2 Phase 11 tables and every constraint from docs/database-design.md §3.4c–3.4e
 * (ADR-023, ADR-024). Rows are written with raw SQL, so the tests prove the DATABASE enforces
 * each rule, independently of application code (NFR-11).
 */
const prisma = createTestPrisma();

const UNIQUE = '23505';
const CHECK = '23514';
const FOREIGN_KEY = '23503';
const NOT_NULL = '23502';

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase(prisma);
});

async function insertUser(role: 'user' | 'admin' = 'user'): Promise<string> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO users (name, email, password_hash, role)
    VALUES ('Asha Rao', ${`user-${crypto.randomUUID()}@example.com`}, 'hash', ${role}::user_role)
    RETURNING id`;
  return rows[0]!.id;
}

async function insertEvent(): Promise<string> {
  const venues = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO venues (name, city) VALUES (${`Hall ${crypto.randomUUID()}`}, 'Testpur') RETURNING id`;
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO events (code, name, venue_id, category, starts_at, ticket_price, seats_available)
    VALUES (${`TEST-${Math.floor(Math.random() * 1e9)}`}, 'Rock Night', ${venues[0]!.id}::uuid,
            'concert', '2030-01-01T12:00:00Z', 49.99, 0)
    RETURNING id`;
  return rows[0]!.id;
}

interface EntryRow {
  status?: string;
  notifiedAt?: Date | null;
  expiresAt?: Date | null;
  resolvedAt?: Date | null;
}

const JOINED = new Date('2029-12-01T10:00:00Z');
const NOTIFIED = new Date('2029-12-01T11:00:00Z');
const EXPIRES = new Date('2029-12-01T11:30:00Z');

function insertEntry(eventId: string, userId: string, o: EntryRow = {}) {
  return prisma.$queryRaw<{ id: string; seq: bigint }[]>`
    INSERT INTO waitlist_entries
      (event_id, user_id, status, joined_at, notified_at, notification_expires_at, resolved_at)
    VALUES (${eventId}::uuid, ${userId}::uuid, ${o.status ?? 'waiting'}::waitlist_status, ${JOINED},
            ${o.notifiedAt ?? null}, ${o.expiresAt ?? null}, ${o.resolvedAt ?? null})
    RETURNING id, seq`;
}

const notified = { status: 'notified', notifiedAt: NOTIFIED, expiresAt: EXPIRES } as const;

describe('migration', () => {
  it('creates the waitlist and notification tables', async () => {
    const rows = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name IN ('waitlist_entries', 'waitlist_wakeups', 'notification_outbox',
                            'notification_attempts')
       ORDER BY table_name`;
    expect(rows.map((row) => row.table_name)).toEqual([
      'notification_attempts',
      'notification_outbox',
      'waitlist_entries',
      'waitlist_wakeups',
    ]);
  });

  it('creates the partial indexes the waitlist relies on', async () => {
    const rows = await prisma.$queryRaw<{ indexname: string; indexdef: string }[]>`
      SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'waitlist_entries'`;
    const byName = new Map(rows.map((row) => [row.indexname, row.indexdef]));
    expect(byName.get('waitlist_entries_active_key')).toMatch(/UNIQUE.*WHERE/);
    expect(byName.get('waitlist_entries_window_key')).toMatch(/UNIQUE.*WHERE/);
    expect(byName.get('waitlist_entries_fifo_idx')).toMatch(/WHERE/);
    expect(byName.get('waitlist_entries_expiry_idx')).toMatch(/WHERE/);
    expect(byName.has('waitlist_entries_user_idx')).toBe(true);
  });
});

describe('waitlist_entries', () => {
  it('numbers entries in insertion order with a durable sequence', async () => {
    const eventId = await insertEvent();
    const [first] = await insertEntry(eventId, await insertUser());
    const [second] = await insertEntry(eventId, await insertUser());
    expect(second!.seq).toBeGreaterThan(first!.seq);
  });

  it('refuses to set seq by hand (GENERATED ALWAYS)', async () => {
    const eventId = await insertEvent();
    const userId = await insertUser();
    await expectSqlState(
      prisma.$executeRaw`
        INSERT INTO waitlist_entries (seq, event_id, user_id, joined_at)
        VALUES (1, ${eventId}::uuid, ${userId}::uuid, now())`,
      '428C9',
    );
  });

  it('allows one active entry per account per event, and a new one after it ends', async () => {
    const eventId = await insertEvent();
    const userId = await insertUser();
    await insertEntry(eventId, userId);
    await expectSqlState(insertEntry(eventId, userId), UNIQUE);
    await expectSqlState(insertEntry(eventId, userId, notified), UNIQUE);

    await prisma.$executeRaw`
      UPDATE waitlist_entries SET status = 'left', resolved_at = now() WHERE user_id = ${userId}::uuid`;
    await expect(insertEntry(eventId, userId)).resolves.toHaveLength(1);
    // The same account may wait for other events.
    await expect(insertEntry(await insertEvent(), userId)).resolves.toHaveLength(1);
  });

  it('allows at most one notified entry per event', async () => {
    const eventId = await insertEvent();
    await insertEntry(eventId, await insertUser(), notified);
    await expectSqlState(insertEntry(eventId, await insertUser(), notified), UNIQUE);
    // Another event can have its own window.
    await expect(
      insertEntry(await insertEvent(), await insertUser(), notified),
    ).resolves.toHaveLength(1);
  });

  it('keeps the timestamps consistent with the status', async () => {
    const eventId = await insertEvent();
    const user = () => insertUser();
    // waiting: nothing else set
    await expectSqlState(insertEntry(eventId, await user(), { notifiedAt: NOTIFIED }), CHECK);
    await expectSqlState(insertEntry(eventId, await user(), { resolvedAt: NOTIFIED }), CHECK);
    // notified: needs both window timestamps, the end after the start, and no resolution
    await expectSqlState(
      insertEntry(eventId, await user(), { status: 'notified', notifiedAt: NOTIFIED }),
      CHECK,
    );
    await expectSqlState(
      insertEntry(eventId, await user(), { ...notified, expiresAt: NOTIFIED }),
      CHECK,
    );
    await expectSqlState(
      insertEntry(eventId, await user(), { ...notified, resolvedAt: EXPIRES }),
      CHECK,
    );
    // final states need resolved_at; expired also needs notified_at
    await expectSqlState(insertEntry(eventId, await user(), { status: 'left' }), CHECK);
    await expectSqlState(
      insertEntry(eventId, await user(), { status: 'expired', resolvedAt: EXPIRES }),
      CHECK,
    );
    await expect(
      insertEntry(eventId, await user(), { ...notified, status: 'expired', resolvedAt: EXPIRES }),
    ).resolves.toHaveLength(1);
    await expect(
      insertEntry(eventId, await user(), { status: 'closed', resolvedAt: EXPIRES }),
    ).resolves.toHaveLength(1);
  });

  it('rejects entries for unknown users or events, and protects their history', async () => {
    const eventId = await insertEvent();
    const userId = await insertUser();
    await expectSqlState(insertEntry(crypto.randomUUID(), userId), FOREIGN_KEY);
    await expectSqlState(insertEntry(eventId, crypto.randomUUID()), FOREIGN_KEY);
    await insertEntry(eventId, userId);
    await expectSqlState(
      prisma.$executeRaw`DELETE FROM users WHERE id = ${userId}::uuid`,
      FOREIGN_KEY,
    );
    await expectSqlState(
      prisma.$executeRaw`DELETE FROM events WHERE id = ${eventId}::uuid`,
      FOREIGN_KEY,
    );
  });
});

describe('waitlist_wakeups', () => {
  it('keeps one pending wake-up per event; repeated signals merge', async () => {
    const eventId = await insertEvent();
    const wake = (reason: string) => prisma.$executeRaw`
      INSERT INTO waitlist_wakeups (event_id, requested_at, reason)
      VALUES (${eventId}::uuid, now(), ${reason}::waitlist_wakeup_reason)
      ON CONFLICT (event_id) DO NOTHING`;
    await expect(wake('seats_released')).resolves.toBe(1);
    await expect(wake('seats_added')).resolves.toBe(0);
    await expectSqlState(
      prisma.$executeRaw`INSERT INTO waitlist_wakeups (event_id, requested_at, reason)
                         VALUES (${crypto.randomUUID()}::uuid, now(), 'seats_added')`,
      FOREIGN_KEY,
    );
  });
});

describe('notification_outbox and notification_attempts', () => {
  async function waitingEntry() {
    const eventId = await insertEvent();
    const userId = await insertUser();
    const [entry] = await insertEntry(eventId, userId, notified);
    return { eventId, userId, entryId: entry!.id };
  }

  interface OutboxRow {
    key?: string;
    status?: string;
    attempts?: number;
    lockedUntil?: Date | null;
    sentAt?: Date | null;
    skipReason?: string | null;
    entryId?: string | null;
  }

  function insertOutbox(
    ids: { eventId: string; userId: string; entryId: string },
    o: OutboxRow = {},
  ) {
    return prisma.$queryRaw<{ id: string }[]>`
      INSERT INTO notification_outbox
        (kind, user_id, event_id, waitlist_entry_id, dedupe_key, payload, status, attempts,
         next_attempt_at, locked_until, sent_at, skip_reason)
      VALUES ('waitlist_tickets_available', ${ids.userId}::uuid, ${ids.eventId}::uuid,
              ${o.entryId === undefined ? ids.entryId : o.entryId}::uuid,
              ${o.key ?? `key-${crypto.randomUUID()}`}, '{}'::jsonb,
              ${o.status ?? 'pending'}::notification_status, ${o.attempts ?? 0}, now(),
              ${o.lockedUntil ?? null}, ${o.sentAt ?? null}, ${o.skipReason ?? null})
      RETURNING id`;
  }

  it('stores one row per dedupe key', async () => {
    const ids = await waitingEntry();
    await insertOutbox(ids, { key: 'waitlist_available:x' });
    await expectSqlState(insertOutbox(ids, { key: 'waitlist_available:x' }), UNIQUE);
    await expectSqlState(insertOutbox(ids, { key: '   ' }), CHECK);
  });

  it('keeps status, lease, sent time and skip reason consistent', async () => {
    const ids = await waitingEntry();
    await expectSqlState(insertOutbox(ids, { status: 'sent' }), CHECK);
    await expectSqlState(insertOutbox(ids, { sentAt: new Date() }), CHECK);
    await expectSqlState(insertOutbox(ids, { status: 'sending' }), CHECK);
    await expectSqlState(insertOutbox(ids, { status: 'skipped' }), CHECK);
    await expectSqlState(insertOutbox(ids, { attempts: -1 }), CHECK);
    await expectSqlState(insertOutbox(ids, { attempts: 21 }), CHECK);
    await expect(
      insertOutbox(ids, { status: 'sending', lockedUntil: new Date(), attempts: 1 }),
    ).resolves.toHaveLength(1);
    await expect(insertOutbox(ids, { status: 'sent', sentAt: new Date() })).resolves.toHaveLength(
      1,
    );
    await expect(
      insertOutbox(ids, { status: 'skipped', skipReason: 'window_closed' }),
    ).resolves.toHaveLength(1);
  });

  it('requires the waitlist entry for an availability notification', async () => {
    const ids = await waitingEntry();
    await expectSqlState(insertOutbox(ids, { entryId: null }), CHECK);
    await expectSqlState(insertOutbox(ids, { entryId: crypto.randomUUID() }), FOREIGN_KEY);
  });

  it('numbers attempts once per row and deletes them with their row', async () => {
    const ids = await waitingEntry();
    const [row] = await insertOutbox(ids);
    const attempt = (no: number, outcome = 'retryable_error') => prisma.$executeRaw`
      INSERT INTO notification_attempts (outbox_id, attempt_no, started_at, finished_at, outcome)
      VALUES (${row!.id}::uuid, ${no}, now(), now(), ${outcome}::notification_outcome)`;
    await attempt(1);
    await expectSqlState(attempt(1), UNIQUE);
    await expectSqlState(attempt(0), CHECK);
    await expectSqlState(
      prisma.$executeRaw`INSERT INTO notification_attempts (outbox_id, attempt_no, started_at)
                         VALUES (${row!.id}::uuid, 2, now())`,
      NOT_NULL,
    );
    await prisma.$executeRaw`DELETE FROM notification_outbox WHERE id = ${row!.id}::uuid`;
    const left = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM notification_attempts`;
    expect(Number(left[0]!.n)).toBe(0);
  });
});
