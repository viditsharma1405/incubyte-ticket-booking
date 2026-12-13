# Business Rules and Invariants

Rules marked **A** are quoted or directly derived from `docs/assignment.pdf`. Rules marked **D** are defaults chosen to resolve an ambiguity (see the referenced AMB-xx in `docs/assumptions.md`) and can change after review.

For each rule: what it says, where it is enforced, and how it fails.

Enforcement layers: **V** = request validation (Zod), **S** = service/domain logic, **DB** = PostgreSQL constraint or transaction. The frontend is never a layer of enforcement; it only mirrors rules for UX.

---

## Events

### BR-01 Unique event code (A)

> "No two events may share an event code. Adding or updating an event with a code that already exists must be rejected with a clear error."

- Applies to create **and** update.
- Updating an event while keeping its own code is not a conflict.
- Comparison is case-insensitive after trimming; codes are stored uppercase (D, AMB-05).
- Enforced: S (friendly pre-check) + DB unique index (authoritative; also covers two concurrent creates).
- Failure: `409 Conflict`, e.g. `Event code "ROCK-2027" already exists.` No row created or changed.
- **Generated codes (E, ADR-020):** when a create leaves the code out (the admin form always does), the server issues the next `EVT-000123` from a database sequence. `EVT-` followed by digits is reserved for generated codes: a client sending one gets 400, except an update repeating the event's own code. Codes are not editable in the UI once issued; the API still allows changing a code on update (same uniqueness rule).

### BR-02 Required event attributes (A)

Every event has: unique ID, event code, name, venue, category, date and time, ticket price, seats available.

- Category is one of `concert`, `conference`, `sports`, `theatre` (D, AMB-06).
- Ticket price is a non-negative decimal with 2 decimal places (D, AMB-08).
- Seats available is a whole number ≥ 0 (DB check). At creation it must be ≥ 0 (D).
- Event date/time must be in the future when created or updated (D, AMB-09).
- Enforced: V + DB (NOT NULL, CHECK).
- Failure: `400 Bad Request` with per-field details.

### BR-03 Upcoming events (A, interpretation D)

"Upcoming" means event start time is strictly after the current server time (AMB-03).

---

## Bookings and inventory

### BR-04 Valid ticket count (A)

> "The number of tickets must be a whole number of at least 1 and must not exceed the seats available. Invalid requests must be rejected with a clear error, and seats available must not change."

- `tickets` must be a JSON number that is an integer ≥ 1. Strings such as `"2"`, decimals such as `1.5`, `0`, negatives, `null` and missing are invalid (D on strings, AMB-11).
- `tickets` ≤ seats available **at the moment the transaction commits**, not at the moment the request was read.
- Enforced: V (shape) + S inside a transaction + DB (conditional decrement / row lock and `CHECK (seats_available >= 0)`).
- Failure: shape → `400`; not enough seats → `409` with remaining seat count in the message. Seats unchanged; no booking row.

### BR-05 No booking of past or started events (A)

> "An event whose date and time have already passed cannot be booked."

- An event is bookable only if `event.startsAt > now`. At exactly `now` it is treated as started.
- `now` comes from an injectable clock so that tests are deterministic.
- Enforced: S inside the booking transaction.
- Failure: `409` `Event has already started.` Seats unchanged.

### BR-06 Booking record contents (A)

> "Every successful booking must be stored with the user, the event, the number of tickets, the total price (ticket price at the time of booking multiplied by the number of tickets), the date and time of booking, and a status (confirmed or cancelled)."

- New bookings have status `confirmed`.
- `bookedAt` is set by the server, never accepted from the client.
- Enforced: S + DB (FKs to user and event, NOT NULL, `CHECK (tickets >= 1)`, status enum).

### BR-07 Price snapshot (A)

- `totalPrice = event.ticketPrice × tickets`, computed from the price read inside the booking transaction, stored on the booking.
- Later changes to the event's price never change existing bookings.
- Money uses exact decimal arithmetic (no floating point).

### BR-08 Atomic, oversell-proof booking (A + C)

- Decrementing seats and inserting the booking happen in one transaction; either both happen or neither does.
- Concurrent requests cannot together book more tickets than seats available. `seats_available` can never go below 0.

### BR-09 Add seats (A)

- `seats` must be an integer ≥ 1 (D, AMB-14). Increases seats available by exactly that amount, atomically (`seats = seats + n`, no read-modify-write in application code).
- Admin only. Missing event → `404`.

---

## Cancellation

### BR-10 Ownership (A)

> "Only the user who made a booking can cancel it."

- An Admin who is not the owner also cannot cancel it.
- Failure: `403 Forbidden` (D, AMB-13).

### BR-11 Cancel only before the event starts (A)

- Allowed only if `event.startsAt > now`.
- Failure: `409` `Event has already started; booking can no longer be cancelled.`

### BR-12 Cancellation effects (A)

> "Cancelling marks the booking as cancelled and returns its tickets to the seats available."

- Status `confirmed` → `cancelled` and `seats_available += booking.tickets` in one transaction.
- Optionally records `cancelledAt` (R).

### BR-13 No double cancellation (A)

> "A booking cannot be cancelled twice."

- Second cancel → `409` `Booking is already cancelled.` Seats are **not** restored again.
- Must hold under concurrency: the status transition is a conditional update (`WHERE status = 'confirmed'`) so two simultaneous cancels restore seats once.

### BR-18 Event deletion is a soft delete (D, AMB-07 decided)

- `DELETE /api/events/:id` sets `deletedAt`; the row and all its bookings stay in the database.
- A deleted event is treated as not found (404) by list, search, update, delete, book and add-seats.
- Bookings of a deleted event remain in the owner's My Bookings, flagged as removed. They are not auto-cancelled.
- Enforced: S + repository (every event query filters `deletedAt IS NULL`). Unique code: a deleted event's code stays reserved permanently (full unique index; ADR-006).

---

## Identity and access

### BR-14 Authentication required (A)

All event and booking endpoints are "Protected": a valid, unexpired token is required, including `GET /api/events` and `GET /api/events/search` (AMB-01, decided).

### BR-15 Admin-only operations (A)

Create, update, delete events and add seats require the Admin role.

### BR-16 No self-service admins (C)

Registration always creates a regular user. Any role in the registration payload is ignored or rejected. Admins are created only by the seed script from `ADMIN_EMAIL` / `ADMIN_PASSWORD` environment variables; no credentials in code (AMB-02, decided).

### BR-17 Unique user email (D, AMB-15)

Emails are unique, case-insensitive; stored lowercased.

## Venues (enhancement, approved 2026-12-11; ADR-019)

### BR-19 One event per venue per calendar date (E)

- A venue hosts at most one **active** (not deleted) event per calendar date, whatever the start time. The date is the date in **India (Asia/Kolkata, UTC+05:30)**, the same for every admin wherever their browser is.
- Other venues may host events on the same date and time; the venue is free again from 00:00 IST the next date. Listed and admin-added venues follow the same rule.
- Applies to create and to updates that change the venue or the start time; an update that keeps both never conflicts with itself. Deleted events free their date.
- Failure: `409 VENUE_UNAVAILABLE`, e.g. `Wankhede Stadium, Mumbai already has an event on 2027-03-01.` Nothing is stored or changed.
- Enforced: **DB** (partial unique index `events_venue_day_key`, atomic for concurrent requests); the admin form only helps by greying out booked venues.

### BR-20 Venues are unique by name and city (E)

- A venue has a name and a city, both stored trimmed with single spaces. Two venues may share a name in different cities; the same name and city (ignoring case) is one venue.
- "Other – Add a new venue" with an existing name and city reuses that venue. The new venue is saved in the same transaction as its event, so a rejected event leaves no venue behind.
- Inactive venues are not offered and cannot be chosen for an event; events already there keep them.
- Enforced: **DB** (unique expression index `venues_name_city_key` on lower(name), lower(city); CHECK constraints for the stored form) + S.

---

## Waitlist (V2 Phase 11, approved 2026-12-13; ADR-024)

### BR-21 Joining (E)

- Any signed-in account (user or admin) may join the waitlist of an event that exists, is not removed, has not started and is sold out (`seats_available = 0`). One active entry per account per event (DB). Rejoining after an entry ended creates a new entry at the back.

### BR-22 Who is notified (E)

- When seats are available, the earliest `waiting` entry (by `seq`) whose owner **currently has the role `user`** is notified. Admin entries are skipped and never notified, because admins cannot book (AMB-18); they never delay a customer.
- One customer per event at a time (DB: at most one `notified` entry per event). The window lasts 30 minutes or until the event starts, whichever is first.
- Nobody is notified when no seats are available, or when the event is removed or has started (its active entries are closed).

### BR-23 A notification is not a reservation (E)

- Notifying, expiring and closing never change `seats_available`. Anyone may book the seats meanwhile; the notified customer books through the normal booking API and may get `409 INSUFFICIENT_SEATS`.

### BR-24 How a window ends (E)

- The customer books (any confirmed booking for the event): entry `booked`. They leave: `left`. The window ends: `expired`. The event is removed or starts: `closed`. All four are final. After `booked`, `left` or `expired`, the next customer is notified if seats are available.

### BR-25 What triggers processing (E)

- A cancellation, admin add-seats, a notified customer's booking and a notified customer leaving each record a wake-up in the same transaction as their change; the end of a window is found by the worker. Processing happens in the background, never inside the request.

### BR-26 Email never decides an outcome (E)

- The availability email is sent by the worker after commit. Its failure never affects bookings, cancellations or add-seats, never extends a window and never changes the waitlist. An email that no longer applies when it is due is skipped, not sent.

## Admin analytics (V2 Phase 13, approved 2026-12-13; ADR-026)

### BR-27 Booking value, not revenue (E)

Analytics reports the value of bookings (ticket price × tickets, as stored at booking time). It never calls it revenue and never claims money was collected or refunded: the system has no payments. No attendance metric exists (no check-in).

### BR-28 Two time bases, never mixed (E)

(Phase 14, ADR-027: with partial cancellation, cancelled and still-confirmed figures split each booking by ticket; "cancellations made" counts each cancellation by its own time.)

"Bookings made" is the cohort of bookings with `booked_at` in the range, with each booking's status as of now; its net value is its gross value minus the value of the bookings **of that cohort** cancelled since. "Cancellations made" counts bookings with `cancelled_at` in the range and is reported separately, never subtracted again. Ranges are India calendar days, inclusive.

### BR-29 Analytics is read-only and admin-only (E)

Analytics never changes bookings, events, inventory or waitlist rows. Only admins can read it.

### BR-30 Customer demand only (E)

Waitlist demand and conversion count customer entries only; admin entries are reported separately (admins cannot book, AMB-18).

## Partial cancellation and live waitlist (Phase 14; ADR-027, ADR-028)

### BR-31 Partial cancellation (E)

- The owner may cancel any number of a booking's still-confirmed tickets, from 1 to all, before the event starts; the same owner, start-time and removed-event rules as whole cancellation apply (BR-07, BR-08, ADR-006).
- Cancelled tickets return to sale in the same transaction. The booking is `cancelled` only when every ticket is; `cancelled_at` is the time of that last cancellation.
- What was booked (tickets, unit price, total) never changes; the cancelled value is unit price × tickets cancelled. Nothing is refunded (no payments).

### BR-32 Live waitlist updates are private (E)

- A live waitlist frame contains only the stream owner's own entries. The live alert is extra to the email, never a replacement, and never holds a ticket.

## Invariants summary (must always be true in the database)

1. `events.code` is unique.
2. `events.seats_available >= 0`.
3. `bookings.tickets >= 1`.
4. `bookings.total_price >= 0` and equals the event price at booking time × tickets.
5. `bookings.status ∈ {confirmed, cancelled}`; a booking moves from `confirmed` to `cancelled` at most once and never back.
6. Every booking references an existing user and an existing event (events are never hard-deleted, so the reference always resolves).
7. `users.email` is unique.
8. At most one active event per venue per calendar date in India (BR-19).
9. Venues are unique by (lower(name), lower(city)); every event references an existing venue (BR-20).
10. At most one active waitlist entry per account per event, and at most one `notified` entry per event (BR-21, BR-22).
11. Each logical notification has one outbox row (unique `dedupe_key`); a `sent` row has `sent_at` (ADR-023).
