# Database Design

**Phase:** 2. Status: **reviewed and approved by the developer (2026-12-10)**.
**Engine:** PostgreSQL 16 (compatible with ≥ 14). **Access:** Prisma ORM; constraints Prisma can't express are added as raw SQL in the migration.

---

## 1. Entities

Three tables: `users`, `events`, `bookings`.

Entities considered and **rejected** (YAGNI):

| Candidate                     | Why not                                                                                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `categories` table            | Four fixed categories (AMB-06). A PostgreSQL enum is simpler and still enforced by the database.                                               |
| `seats` / `inventory` table   | Seats are a count, not numbered places. A counter on the event row, guarded by CHECKs and a row lock, is the simplest correct model (ADR-004). |
| Seat-adjustment ledger        | Not required; bookings already record every booking and cancellation.                                                                          |
| `sessions` / `refresh_tokens` | Not required. Sessions are stateless JWTs in an HttpOnly cookie; server-side revocation is out of scope (ADR-007).                             |
| `payments`                    | Out of scope.                                                                                                                                  |

## 2. ER diagram

```mermaid
erDiagram
    USERS ||--o{ BOOKINGS : "makes"
    EVENTS ||--o{ BOOKINGS : "is booked in"
    VENUES ||--o{ EVENTS : "hosts"

    USERS {
        uuid id PK
        varchar name
        varchar email UK "lowercase"
        text password_hash
        user_role role "user or admin"
        timestamptz created_at
        timestamptz updated_at
    }

    EVENTS {
        uuid id PK
        varchar code UK "uppercase, reserved permanently, incl. deleted"
        varchar name
        uuid venue_id FK "RESTRICT; one active event per venue per India date"
        event_category category "concert, conference, sports, theatre"
        timestamptz starts_at
        numeric ticket_price "10,2 between 0 and 99999999.99"
        integer seats_available "between 0 and 1000000000"
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at "null means active"
    }

    VENUES {
        uuid id PK
        varchar name "trimmed, single spaces"
        varchar city "trimmed, single spaces"
        boolean is_active
        boolean is_predefined "curated list"
        timestamptz created_at
    }

    BOOKINGS {
        uuid id PK
        uuid user_id FK "RESTRICT"
        uuid event_id FK "RESTRICT"
        integer tickets "between 1 and 1000000"
        numeric unit_price "10,2 price snapshot"
        numeric total_price "16,2 = unit_price x tickets"
        booking_status status "confirmed or cancelled"
        timestamptz booked_at
        timestamptz cancelled_at "set if and only if cancelled"
    }
```

Relationships: a user has 0..n bookings; an event has 0..n bookings; each booking belongs to exactly one user and one event. Soft-deleted events keep their row, so their bookings always resolve to the event.

## 3. Tables

Naming: snake_case in SQL, camelCase in Prisma/TypeScript (`@map` / `@@map`). Enum values are lowercase to match the API and the assignment wording.

### 3.1 Enums

```sql
CREATE TYPE user_role       AS ENUM ('user', 'admin');
CREATE TYPE event_category  AS ENUM ('concert', 'conference', 'sports', 'theatre');
CREATE TYPE booking_status  AS ENUM ('confirmed', 'cancelled');
-- V2 Phase 11 (ADR-023, ADR-024)
CREATE TYPE waitlist_status        AS ENUM ('waiting', 'notified', 'booked', 'expired', 'left', 'closed');
CREATE TYPE waitlist_wakeup_reason AS ENUM ('seats_released', 'seats_added', 'notified_user_booked', 'notified_user_left');
CREATE TYPE notification_kind      AS ENUM ('waitlist_tickets_available');  -- Phase 12 adds five kinds
CREATE TYPE notification_status    AS ENUM ('pending', 'sending', 'sent', 'failed', 'skipped');
CREATE TYPE notification_outcome   AS ENUM ('sent', 'retryable_error', 'permanent_error', 'skipped');
```

### 3.2 `users`

| Column        | Type         | Null | Default             | Notes                |
| ------------- | ------------ | ---- | ------------------- | -------------------- |
| id            | uuid         | no   | `gen_random_uuid()` | PK                   |
| name          | varchar(100) | no   |                     | trimmed, 1–100 chars |
| email         | varchar(254) | no   |                     | stored lowercased    |
| password_hash | text         | no   |                     | bcrypt hash          |
| role          | user_role    | no   | `'user'`            |                      |
| created_at    | timestamptz  | no   | `now()`             |                      |
| updated_at    | timestamptz  | no   | `now()`             | Prisma `@updatedAt`  |

Constraints:

- `users_pkey` PRIMARY KEY (id)
- `users_email_key` UNIQUE (email)
- `users_email_lowercase_chk` CHECK (email = lower(email))
- `users_name_not_blank_chk` CHECK (length(trim(name)) > 0)

### 3.3 `events`

| Column          | Type           | Null | Default             | Notes                                               |
| --------------- | -------------- | ---- | ------------------- | --------------------------------------------------- |
| id              | uuid           | no   | `gen_random_uuid()` | PK                                                  |
| code            | varchar(30)    | no   |                     | normalised uppercase; `EVT-000123` when generated   |
| name            | varchar(150)   | no   |                     |                                                     |
| venue_id        | uuid           | no   |                     | FK → venues (ADR-019; was `venue varchar(150)`)     |
| category        | event_category | no   |                     |                                                     |
| starts_at       | timestamptz    | no   |                     | UTC                                                 |
| ticket_price    | numeric(10,2)  | no   |                     | max 99 999 999.99                                   |
| seats_available | integer        | no   |                     | changed only by the inventory module after creation |
| created_at      | timestamptz    | no   | `now()`             |                                                     |
| updated_at      | timestamptz    | no   | `now()`             |                                                     |
| deleted_at      | timestamptz    | yes  | null                | soft-delete marker                                  |

Constraints:

- `events_pkey` PRIMARY KEY (id)
- `events_code_key` UNIQUE (code) — **full, not partial**: a deleted event's code stays reserved permanently; no new event can reuse it (ADR-006)
- `events_code_format_chk` CHECK (code ~ '^[A-Z0-9-]{2,30}$')
- `events_name_not_blank_chk` CHECK (length(trim(name)) > 0)
- `events_venue_id_fkey` FOREIGN KEY (venue_id) → venues ON DELETE RESTRICT
- `events_venue_day_key` UNIQUE (venue_id, (starts_at AT TIME ZONE 'Asia/Kolkata')::date) WHERE deleted_at IS NULL — one active event per venue per calendar date in India (ADR-019). Deleted events free the date. Concurrent inserts/updates are decided by the index: the second waits for the first and then fails with 23505. PostgreSQL checks `events_code_key` (older) first, so a taken code is reported before an occupied venue. Also serves the foreign key.
- `events_ticket_price_chk` CHECK (ticket_price >= 0)
- `events_seats_available_chk` CHECK (seats_available BETWEEN 0 AND 1000000000) — lower bound: oversell backstop; upper bound: hard ceiling for the configurable capacity limit (§6.4)

Indexes:

- `events_upcoming_idx` ON (starts_at) WHERE deleted_at IS NULL — upcoming list and date-range search.
- `events_category_starts_at_idx` ON (category, starts_at) WHERE deleted_at IS NULL — category filter.
- Name/venue `ILIKE '%term%'` uses a sequential scan at kata scale; a `pg_trgm` GIN index is the upgrade path if data grows (not added now).

### 3.4 `bookings`

| Column       | Type           | Null | Default             | Notes                         |
| ------------ | -------------- | ---- | ------------------- | ----------------------------- |
| id           | uuid           | no   | `gen_random_uuid()` | PK                            |
| user_id      | uuid           | no   |                     | FK → users.id                 |
| event_id     | uuid           | no   |                     | FK → events.id; never changes |
| tickets      | integer        | no   |                     |                               |
| unit_price   | numeric(10,2)  | no   |                     | ticket price at booking time  |
| total_price  | numeric(16,2)  | no   |                     | unit_price × tickets          |
| status       | booking_status | no   | `'confirmed'`       |                               |
| booked_at    | timestamptz    | no   |                     | from the application clock    |
| cancelled_at | timestamptz    | yes  | null                |                               |

Constraints:

- `bookings_pkey` PRIMARY KEY (id)
- `bookings_user_id_fkey` FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT
- `bookings_event_id_fkey` FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE RESTRICT ON UPDATE RESTRICT
- `bookings_tickets_chk` CHECK (tickets BETWEEN 1 AND 1000000) — 1 is the assessment rule; 1 000 000 is the hard ceiling for the configurable ticket limit (§6.4)
- `bookings_unit_price_chk` CHECK (unit_price >= 0)
- `bookings_total_price_chk` CHECK (total_price = unit_price * tickets)
- `bookings_cancelled_at_chk` CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))

**Precision check:** the largest possible total is 99 999 999.99 × 1 000 000 = 99 999 999 990 000.00 (14 integer digits). `numeric(16,2)` holds up to 99 999 999 999 999.99, so no valid booking can overflow. (The earlier draft's `numeric(12,2)` could overflow; fixed in this revision.)

Indexes:

- `bookings_user_id_booked_at_idx` ON (user_id, booked_at DESC) — my bookings, newest first.
- `bookings_event_id_status_idx` ON (event_id, status) — FK lookups and the confirmed-tickets sum used by add-seats.

### 3.4a `venues` (ADR-019)

| Column        | Type         | Null | Default             | Notes                                                 |
| ------------- | ------------ | ---- | ------------------- | ----------------------------------------------------- |
| id            | uuid         | no   | `gen_random_uuid()` | PK                                                    |
| name          | varchar(150) | no   |                     | stored trimmed with single spaces                     |
| city          | varchar(80)  | no   |                     | stored trimmed with single spaces                     |
| is_active     | boolean      | no   | true                | inactive venues are not offered and cannot be chosen  |
| is_predefined | boolean      | no   | false               | true for the 30 listed venues loaded by the migration |
| created_at    | timestamptz  | no   | `now()`             |                                                       |

Constraints and indexes:

- `venues_name_normalized_chk`, `venues_city_normalized_chk` CHECK (x <> '' AND x = regexp_replace(btrim(x), '\s+', ' ', 'g'))
- `venues_name_city_key` UNIQUE (lower(name), lower(city)) — duplicates are decided by the database; `INSERT … ON CONFLICT DO NOTHING` makes concurrent "add venue" requests end with one row.

Migration `20261211071133_venues`: creates the table, loads the curated list (stadiums, convention centres, auditoriums and concert grounds across India), turns each distinct existing free-text venue into an added venue with city "Unspecified", and first stops, before changing anything, if two active events would clash (AMB-26). `prisma migrate diff` reports no drift: Prisma leaves expression indexes alone.

### 3.4b Sequence `event_code_seq` (ADR-020)

A bigint sequence; the create transaction calls `nextval()` when no code is given and stores `EVT-` + the number padded to at least six digits. `nextval()` is never rolled back, so concurrent creates get distinct numbers and failed creates leave gaps. Migration `20261211075149_event_code_sequence` starts the sequence after the highest existing `EVT-<digits>` code. Prisma does not model standalone sequences; `prisma migrate diff` reports no drift.

### 3.4c `waitlist_entries` (V2 Phase 11, ADR-024)

| Column                  | Type            | Null | Default             | Notes                                                          |
| ----------------------- | --------------- | ---- | ------------------- | -------------------------------------------------------------- |
| id                      | uuid            | no   | `gen_random_uuid()` | PK                                                             |
| seq                     | bigint          | no   | identity            | `GENERATED ALWAYS AS IDENTITY`, UNIQUE: the durable FIFO order |
| event_id                | uuid            | no   |                     | FK → events RESTRICT                                           |
| user_id                 | uuid            | no   |                     | FK → users RESTRICT (user or admin)                            |
| status                  | waitlist_status | no   | `waiting`           |                                                                |
| joined_at               | timestamptz(3)  | no   |                     | app clock                                                      |
| notified_at             | timestamptz(3)  | yes  |                     |                                                                |
| notification_expires_at | timestamptz(3)  | yes  |                     | `least(notified_at + window, starts_at)`                       |
| resolved_at             | timestamptz(3)  | yes  |                     | when the entry reached a final state                           |

Constraints and indexes:

- `waitlist_entries_waiting_chk`: `waiting` ⇒ `notified_at`, `notification_expires_at`, `resolved_at` are null.
- `waitlist_entries_notified_chk`: `notified` ⇒ `notified_at` and `notification_expires_at` set, `notification_expires_at > notified_at`, `resolved_at` null.
- `waitlist_entries_resolved_chk`: `status IN (booked, expired, left, closed)` exactly when `resolved_at` is set.
- `waitlist_entries_expired_chk`: `expired` ⇒ `notified_at` set.
- `waitlist_entries_window_pair_chk`: `notified_at` and `notification_expires_at` are both set or both null (a booked, left or closed entry keeps the window it had, if any). Added during implementation.
- `waitlist_entries_active_key` UNIQUE (event_id, user_id) WHERE status IN ('waiting','notified') — one active entry per account per event. The migration and `schema.prisma` write the predicate as `status = ANY (ARRAY['waiting'::waitlist_status, 'notified'::waitlist_status])`, the form PostgreSQL stores, so `prisma migrate diff` reports no drift.
- `waitlist_entries_window_key` UNIQUE (event_id) WHERE status = 'notified' — **at most one active notification window per event**.
- `waitlist_entries_fifo_idx` (event_id, seq) WHERE status = 'waiting'; `waitlist_entries_expiry_idx` (notification_expires_at) WHERE status = 'notified'; `waitlist_entries_user_idx` (user_id, joined_at DESC).

A CHECK cannot read `users.role`, so "admins are never notified" is enforced by the single statement that notifies (it selects only `role = 'user'` owners) and by integration tests.

### 3.4d `waitlist_wakeups` (V2 Phase 11, ADR-024)

| Column       | Type                   | Null | Notes                                                  |
| ------------ | ---------------------- | ---- | ------------------------------------------------------ |
| event_id     | uuid                   | no   | PK, FK → events RESTRICT: one pending signal per event |
| requested_at | timestamptz(3)         | no   | the earliest request                                   |
| reason       | waitlist_wakeup_reason | no   | for logs only                                          |

Written with `INSERT … ON CONFLICT (event_id) DO NOTHING` inside the booking, cancellation, add-seats or leave transaction; deleted by the worker in the transaction that processes the event.

### 3.4e `notification_outbox` and `notification_attempts` (V2 Phase 11, ADR-023)

`notification_outbox`:

| Column              | Type                | Null | Notes                                                               |
| ------------------- | ------------------- | ---- | ------------------------------------------------------------------- |
| id                  | uuid                | no   | PK; also the provider idempotency key                               |
| kind                | notification_kind   | no   |                                                                     |
| user_id             | uuid                | no   | FK → users RESTRICT; the address is read when sending, never copied |
| event_id            | uuid                | no   | FK → events RESTRICT                                                |
| waitlist_entry_id   | uuid                | yes  | FK → waitlist_entries RESTRICT                                      |
| dedupe_key          | varchar(200)        | no   | UNIQUE, not blank: one row per logical notification                 |
| payload             | jsonb               | no   | snapshots only, never secrets or addresses                          |
| status              | notification_status | no   | default `pending`                                                   |
| attempts            | integer             | no   | default 0, CHECK 0…20                                               |
| next_attempt_at     | timestamptz(3)      | no   |                                                                     |
| locked_until        | timestamptz(3)      | yes  | worker lease                                                        |
| skip_reason         | varchar(50)         | yes  |                                                                     |
| last_error_code     | varchar(100)        | yes  | code only, never a provider message                                 |
| provider_message_id | varchar(100)        | yes  |                                                                     |
| created_at, sent_at | timestamptz(3)      |      | `sent_at` null until sent                                           |

CHECKs: `sent` exactly when `sent_at` is set; `sending` ⇒ `locked_until` set; `skipped` ⇒ `skip_reason` set; `waitlist_tickets_available` ⇒ `waitlist_entry_id` set. Indexes: (next_attempt_at) WHERE pending; (locked_until) WHERE sending; (user_id, created_at DESC).

`notification_attempts`: `id` uuid PK; `outbox_id` FK → notification_outbox **ON DELETE CASCADE** (an attempt belongs to its row); `attempt_no` int ≥ 1; `started_at`, `finished_at`; `outcome` notification_outcome; `error_code` varchar(100); `http_status` int; `provider_message_id`; UNIQUE (outbox_id, attempt_no).

Phase 12 adds the other notification kinds, `booking_id` and `event_change_id` columns, `event_changes` and `notification_settings`; Phase 13 adds `bookings_booked_at_idx`. All V2 migrations only add objects: existing tables keep their columns and constraints.

### 3.5 Referential deletion behaviour

| Relationship                                                             | ON DELETE | Reason                                                                                                          |
| ------------------------------------------------------------------------ | --------- | --------------------------------------------------------------------------------------------------------------- |
| bookings → users                                                         | RESTRICT  | Booking history must never disappear. There is no user deletion feature.                                        |
| events → venues                                                          | RESTRICT  | A venue with events cannot be deleted; retire it with `is_active = false` instead.                              |
| bookings → events                                                        | RESTRICT  | Events are only soft-deleted; RESTRICT makes an accidental hard delete fail instead of silently losing history. |
| waitlist_entries, waitlist_wakeups, notification_outbox → events / users | RESTRICT  | Waitlist and notification history is kept; nothing is hard-deleted.                                             |
| notification_attempts → notification_outbox                              | CASCADE   | Attempts are part of their outbox row's history (a future retention purge, ISS-21, removes both).               |

## 4. Constraints Prisma can't express

Added by editing the generated migration (`prisma migrate dev --create-only`, then append SQL):

- all `CHECK` constraints in §3
- partial indexes (`WHERE deleted_at IS NULL`)
- expression indexes (`venues_name_city_key`, `events_venue_day_key`) and the curated venue rows (ADR-019)
- the `event_code_seq` sequence (ADR-020)

Integration tests insert rows that violate each constraint directly through Prisma and assert that the database rejects them (NFR-11), so a forgotten constraint fails a test.

## 5. Booking history and price preservation

- The booking transaction reads `ticket_price` **while holding the event row lock** and stores it as `bookings.unit_price`, with `total_price = unit_price × tickets`.
- Later price edits never touch existing bookings.
- Money is `numeric` in SQL and `Prisma.Decimal` in TypeScript, never a JS `number`; serialised as two-decimal strings (`"59.97"`) (ADR-005).
- Soft-deleted events keep their row, so a booking always shows the event's name, venue and date.

## 6. Inventory invariants and transactions

### 6.1 Invariants

1. `0 <= seats_available <= 1 000 000 000` (DB CHECK).
2. **Conservation:** `seats_available + Σ tickets of confirmed bookings` (the event's _capacity_) changes only through add-seats. Booking moves seats from available to confirmed; cancelling moves them back.
3. Capacity ≤ `MAX_SEATS_PER_EVENT` (configurable, ≤ 1 000 000 000), enforced at creation and at add-seats. Because of (2), cancellation can never push `seats_available` above it.
4. A booking moves `confirmed → cancelled` at most once and never back.
5. `total_price = unit_price × tickets` (DB CHECK).

### 6.2 Booking (ADR-003)

```sql
BEGIN;  -- READ COMMITTED
SELECT id, starts_at, ticket_price, seats_available, deleted_at
  FROM events WHERE id = $eventId FOR UPDATE;
-- assertCanBook (pure, injected now), all on the locked row:
--   no row or deleted_at IS NOT NULL → 404 EVENT_NOT_FOUND
--   starts_at <= now                 → 409 EVENT_STARTED
--   tickets > seats_available        → 409 INSUFFICIENT_SEATS
UPDATE events
   SET seats_available = seats_available - $tickets, updated_at = now()
 WHERE id = $eventId AND deleted_at IS NULL AND seats_available >= $tickets;
-- must affect exactly 1 row; 0 rows → throw INSUFFICIENT_SEATS → ROLLBACK (safeguard)
INSERT INTO bookings (user_id, event_id, tickets, unit_price, total_price, status, booked_at)
VALUES ($userId, $eventId, $tickets, $lockedPrice, $lockedPrice * $tickets, 'confirmed', $now);
COMMIT;
```

The conditional `WHERE seats_available >= $tickets` duplicates the check made under the lock on purpose. If the locking were ever removed or bypassed by a future change, this update still could not make inventory negative, and the CHECK constraint is a third layer.

### 6.3 Cancellation

```sql
-- outside the transaction: identify the event (booking.event_id never changes)
SELECT event_id FROM bookings WHERE id = $bookingId;             -- none → 404 BOOKING_NOT_FOUND

BEGIN;
SELECT id, starts_at, deleted_at FROM events WHERE id = $eventId FOR UPDATE;            -- lock 1
SELECT id, user_id, event_id, tickets, status FROM bookings WHERE id = $bookingId FOR UPDATE;  -- lock 2
-- assertCanCancel (pure), all on locked rows:
--   booking missing (defensive) → 404 BOOKING_NOT_FOUND
--   booking.user_id <> caller    → 403 NOT_BOOKING_OWNER
--   status <> 'confirmed'        → 409 BOOKING_ALREADY_CANCELLED
--   event deleted                → allowed; reported as event.removed (ADR-006)
--   starts_at <= now             → 409 EVENT_STARTED
UPDATE bookings SET status = 'cancelled', cancelled_at = $now
 WHERE id = $bookingId AND status = 'confirmed';
-- must affect exactly 1 row; 0 rows → throw 409 → ROLLBACK (safeguard)
UPDATE events SET seats_available = seats_available + $tickets, updated_at = now()
 WHERE id = $eventId;          -- no deleted_at filter: seats return to the hidden event
COMMIT;
```

Seats are restored exactly once: the increment runs only after the conditional status change affected one row, in the same transaction.

### 6.4 Add seats and defensive limits

```sql
BEGIN;
SELECT id, starts_at, seats_available, deleted_at FROM events WHERE id = $eventId FOR UPDATE;
--   none or deleted → 404; starts_at <= now → 409 EVENT_STARTED
SELECT COALESCE(SUM(tickets), 0) FROM bookings WHERE event_id = $eventId AND status = 'confirmed';
--   seats_available + confirmed + $n > MAX_SEATS_PER_EVENT → 409 SEAT_LIMIT_EXCEEDED
UPDATE events SET seats_available = seats_available + $n, updated_at = now() WHERE id = $eventId;
COMMIT;
```

Defensive limits are **configurable validation limits, not assessment requirements**. Each has a hard ceiling enforced by a DB CHECK, and config validation at startup refuses values above the ceiling, so configuration can never conflict with the database:

| Setting                   | Default   | Allowed config range | Applies to                                                                            | DB ceiling                                   |
| ------------------------- | --------- | -------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------- |
| `MAX_TICKETS_PER_BOOKING` | 100 000   | 1 – 1 000 000        | `tickets` in a booking request                                                        | `bookings_tickets_chk` ≤ 1 000 000           |
| `MAX_SEATS_PER_EVENT`     | 1 000 000 | 1 – 1 000 000 000    | `seatsAvailable` at creation; capacity after add-seats; `seats` per add-seats request | `events_seats_available_chk` ≤ 1 000 000 000 |
| Ticket price              | — (fixed) | 0 – 99 999 999.99    | `ticketPrice`                                                                         | `numeric(10,2)`                              |

Why they exist: to reject absurd input with a clear 400/409 instead of an integer overflow or numeric overflow error from PostgreSQL (EC-BKG-20, EC-SEAT-06).

### 6.5 Why this is safe under concurrency

- **Last seat, two buyers:** the first locks the event row; the second waits at `FOR UPDATE`, then re-reads the committed row, sees 0 seats, and gets 409. Exactly one succeeds.
- **Double cancel:** the second waits for both locks, then sees `status = 'cancelled'` and gets 409; seats are restored once.
- **Booking vs. add-seats vs. price update vs. delete:** all write the same event row and are serialised by its lock; the booking snapshots whichever price was committed when it got the lock; a booking that gets the lock after a delete sees `deleted_at` and gets 404.
- **Deadlocks:** every transaction locks the event row before any booking row, so no wait cycle can form.
- **Lock scope:** one event row; different events never block each other.
- **Defence in depth:** row lock → conditional updates → CHECK constraints.

### 6.6 Implementation notes for Phases 5–6

- Prisma's query builder has no `FOR UPDATE`; `lockEvent` (inventory repository) and `lockBooking` (bookings repository) use `tx.$queryRaw` tagged templates (parameterised). These are the only raw queries.
- Conditional updates use `tx.$executeRaw` or `updateMany` and check the affected row count.
- Interactive transaction options: `maxWait` 5 s, `timeout` 10 s.
- Prisma pool (`connection_limit`) ≥ 5 in tests so concurrency tests really run in parallel.
- `P2002` → 409 `EVENT_CODE_TAKEN` / `EMAIL_TAKEN`; no pre-check query (the unique index is the only race-free check).

## 7. Soft delete

- `DELETE /api/events/:id` → `UPDATE events SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL` (0 rows → 404). Allowed for past and future events.
- **Deleting an event does not cancel existing bookings.** They stay `confirmed`. Their owners can cancel them under the normal rules (before the event's start time, once), and the seats are restored to the hidden event, so the conservation invariant holds for deleted events too.
- The event's code stays reserved permanently (full unique index).
- Events-module queries and the booking/add-seats paths treat `deleted_at IS NOT NULL` as not found. Bookings join events **without** that filter so My Bookings shows removed events (`event.removed = true`).

## 8. Time

- All timestamps `timestamptz` (UTC). Business decisions use the injected application clock, passed into SQL as a parameter (ADR-012).
- `created_at` / `updated_at` may use DB `now()` (audit only).

## 8b. Analytics indexes (V2 Phase 13)

Migration `20261212214515_analytics_indexes` (index-only; no table, column, constraint or row change):

| Index                       | Definition                                      | Serves                                                                                                                                                            |
| --------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bookings_booked_at_idx`    | `(booked_at)`                                   | Bookings made in a range over all users (overview, event cohort, trends). The existing `bookings_user_id_booked_at_idx` leads with `user_id` and cannot serve it. |
| `bookings_cancelled_at_idx` | `(cancelled_at) WHERE cancelled_at IS NOT NULL` | Cancellations made in a range. Partial: only cancelled bookings are indexed.                                                                                      |

**How they were chosen.** `EXPLAIN (ANALYZE, BUFFERS)` of the repository's own SQL (captured through the real `createAnalyticsRepository`) on a throwaway database built from all migrations and filled with 600 000 bookings over three years (20 % cancelled), 1 500 events, 2 000 users and 60 000 waitlist entries; 30-day range, warm cache:

| Query (all events) | No new index               | `booked_at` only | Both indexes                      |
| ------------------ | -------------------------- | ---------------- | --------------------------------- |
| overview           | 55 ms (parallel seq scans) | 40 ms            | **11 ms** (two index range scans) |
| trends (daily)     | 105 ms                     | 30 ms            | **14 ms**                         |
| events             | 180 ms                     | 176 ms           | 187 ms                            |
| waitlist           | 40 ms                      | 30 ms            | 30 ms                             |

Sizes at that scale: `bookings` 67 MB, `bookings_booked_at_idx` 13 MB, `bookings_cancelled_at_idx` 2.7 MB. Filtered to one event every query takes 1–7 ms with or without the new indexes (`bookings_event_id_status_idx` serves them).

**Not added.** Waitlist indexes (a full pass over 60 000 entries is about 30 ms, and waitlists are bounded by demand for sold-out events); a covering index for the events query (its remaining cost is summing current confirmed tickets of every listed event, already through `bookings_event_id_status_idx`; 180 ms is the worst case where all 1 500 events are listed).

**Found on the way.** The first events query summed confirmed tickets in a per-event `LATERAL` subquery; the planner's estimate (1.6 million) switched on JIT compilation, which took 579 ms of 800 ms. It is now one grouped aggregate over the listed events (175 ms, no JIT), and the booking cohort applies the event/venue filter itself (one event: 94 ms → 0.9 ms).

**Applying it.** Plain `CREATE INDEX` blocks writes to `bookings` while it builds (sub-second at this scale). Applied to the local development database on 2026-12-12 21:46 UTC: a row-by-row hash of users, events, bookings, venues, waitlist entries and outbox rows was identical before and after.

## 8c. Partial cancellation and waitlist notifications (Phase 14; ADR-027, ADR-028)

- `bookings.cancelled_tickets integer NOT NULL DEFAULT 0`; CHECK `bookings_cancelled_tickets_chk` (`cancelled_tickets BETWEEN 0 AND tickets`) and `bookings_cancelled_status_chk` (`(status = 'cancelled') = (cancelled_tickets = tickets)`). `tickets`, `unit_price`, `total_price` stay as booked.
- `booking_cancellations (id uuid PK, booking_id uuid NOT NULL FK → bookings ON DELETE RESTRICT, tickets integer NOT NULL CHECK (tickets >= 1), cancelled_at timestamptz(3) NOT NULL)`; indexes `(booking_id, cancelled_at)` and `(cancelled_at)`. Value = `bookings.unit_price × tickets`, computed. Backfill: one row per cancelled booking (`tickets`, `cancelled_at`), and `cancelled_tickets = tickets` for those bookings.
- `bookings_cancelled_at_idx` is dropped: analytics reads cancellation times from `booking_cancellations` now.
- Cancellation (6.3) becomes: lock event, lock booking, revalidate (owner, status, start, remaining ≥ n), `UPDATE bookings SET cancelled_tickets = cancelled_tickets + n, status/cancelled_at when it reaches tickets WHERE status = 'confirmed' AND cancelled_tickets + n <= tickets`, insert the history row, return n seats, waitlist hook. One transaction.
- Trigger `waitlist_entries_notify` (AFTER INSERT OR UPDATE ON waitlist_entries) → `pg_notify('waitlist_entries', {eventId, userId})`; transactional like `events_notify_seats`.

## 9. Seed data

- `seed-admin.ts`: upserts the admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD` (≥ 12 chars) / optional `ADMIN_NAME`.
- Optional `seed-demo.ts` (development only): sample upcoming events for screenshots and manual testing. Never used by tests.
