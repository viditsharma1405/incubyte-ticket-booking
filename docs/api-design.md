# API Design

**Phase:** 2. Status: **reviewed and approved by the developer (2026-12-10)**.
Base path `/api`. JSON only. Timestamps in responses are ISO 8601 UTC (`2027-03-01T14:00:00.000Z`).

## Endpoint inventory

**The assessment specifies 11 endpoints.** One optional endpoint was approved, two supporting endpoints are required by the cookie-based session design (ADR-007), and one read endpoint was added in Phase 7 for the event details page (15 in total), plus `GET /api/venues` for the venue enhancement (16; ADR-019).

| #   | Method | Path                      | Auth    | Role             | Source                                                                                        |
| --- | ------ | ------------------------- | ------- | ---------------- | --------------------------------------------------------------------------------------------- |
| 1   | POST   | /api/auth/register        | —       | —                | Assessment                                                                                    |
| 2   | POST   | /api/auth/login           | —       | —                | Assessment                                                                                    |
| 3   | POST   | /api/events               | session | admin            | Assessment                                                                                    |
| 4   | GET    | /api/events               | session | any              | Assessment                                                                                    |
| 5   | GET    | /api/events/search        | session | any              | Assessment                                                                                    |
| 6   | PUT    | /api/events/:id           | session | admin            | Assessment                                                                                    |
| 7   | DELETE | /api/events/:id           | session | admin            | Assessment                                                                                    |
| 8   | POST   | /api/events/:id/book      | session | user (not admin) | Assessment                                                                                    |
| 9   | POST   | /api/events/:id/add-seats | session | admin            | Assessment                                                                                    |
| 10  | GET    | /api/bookings/me          | session | any              | Assessment                                                                                    |
| 11  | POST   | /api/bookings/:id/cancel  | session | owner            | Assessment                                                                                    |
| 12  | GET    | /api/health               | —       | —                | Optional (approved)                                                                           |
| 13  | GET    | /api/auth/me              | session | any              | Supporting: the SPA can't read an HttpOnly cookie to learn who is logged in                   |
| 14  | POST   | /api/auth/logout          | —       | —                | Supporting: only the server can clear an HttpOnly cookie                                      |
| 15  | GET    | /api/events/:id           | session | any              | Supporting (Phase 7): the event details page must load one event for direct links and reloads |
| 16  | GET    | /api/venues               | session | admin            | Enhancement (ADR-019): the admin form's venue picker, with booked dates                       |
| 17  | GET    | /api/live/seats           | session | any              | Enhancement (ADR-022): live seat counts                                                       |
| 18  | POST   | /api/events/:id/waitlist  | session | user or admin    | V2 Phase 11 (ADR-024): join a sold-out event's waitlist                                       |
| 19  | GET    | /api/waitlist/me          | session | any              | V2 Phase 11 (ADR-024): own waitlist entries                                                   |
| 20  | DELETE | /api/waitlist/:id         | session | owner            | V2 Phase 11 (ADR-024): leave the waitlist                                                     |

---

## 1. Conventions

### 1.1 Response envelope

Success: `{ "data": … }` (object or array). `204 No Content` has no body.

Error:

```json
{
  "error": {
    "code": "INSUFFICIENT_SEATS",
    "message": "Only 3 seats are available for this event.",
    "details": [{ "field": "tickets", "message": "Must be at most 3" }]
  }
}
```

`code` is stable and machine-readable; `message` is safe to display; `details` only for validation errors.

### 1.2 Status codes and error codes

| HTTP | `error.code`                | When                                                                                                                                                                                   |
| ---- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `VALIDATION_ERROR`          | Body/query fails schema or a configurable defensive limit (with `details`)                                                                                                             |
| 400  | `INVALID_JSON`              | Body is not valid JSON                                                                                                                                                                 |
| 401  | `UNAUTHENTICATED`           | Missing, malformed, tampered or expired session cookie; user no longer exists                                                                                                          |
| 401  | `INVALID_CREDENTIALS`       | Login failed (same for unknown email and wrong password)                                                                                                                               |
| 403  | `CSRF_REJECTED`             | Unsafe request with a disallowed `Origin`, or missing/invalid `X-CSRF-Token`                                                                                                           |
| 403  | `FORBIDDEN`                 | Authenticated but not an admin                                                                                                                                                         |
| 403  | `NOT_BOOKING_OWNER`         | Cancelling someone else's booking                                                                                                                                                      |
| 404  | `EVENT_NOT_FOUND`           | No such event, deleted event, or `:id` not a UUID                                                                                                                                      |
| 404  | `BOOKING_NOT_FOUND`         | No such booking, or `:id` not a UUID                                                                                                                                                   |
| 404  | `ROUTE_NOT_FOUND`           | Unknown route                                                                                                                                                                          |
| 409  | `EMAIL_TAKEN`               | Registration with an existing email                                                                                                                                                    |
| 409  | `EVENT_CODE_TAKEN`          | Code used by any other event, **including deleted events**                                                                                                                             |
| 409  | `INSUFFICIENT_SEATS`        | tickets > seats available (includes sold out)                                                                                                                                          |
| 409  | `EVENT_STARTED`             | Book, cancel, update or add seats when `startsAt <= now`                                                                                                                               |
| 409  | `BOOKING_ALREADY_CANCELLED` | Second cancel                                                                                                                                                                          |
| 409  | `VENUE_UNAVAILABLE`         | Create/update would put a second active event at a venue on the same India date (ADR-019)                                                                                              |
| 409  | `SEAT_LIMIT_EXCEEDED`       | Add-seats would push capacity above `MAX_SEATS_PER_EVENT`                                                                                                                              |
| 413  | `PAYLOAD_TOO_LARGE`         | Body > 10 kb                                                                                                                                                                           |
| 429  | `RATE_LIMITED`              | Rate limit exceeded                                                                                                                                                                    |
| 500  | `INTERNAL_ERROR`            | Anything unexpected; no internals exposed                                                                                                                                              |
| 503  | `SERVICE_UNAVAILABLE`       | Health check: database unreachable; any endpoint when the database is busy (no free connection, lock or statement timeout; `Retry-After: 1`, nothing changed, safe to retry — ADR-016) |

**Order of checks:** origin check (403 `CSRF_REJECTED`) → authentication (401) → CSRF token (403 `CSRF_REJECTED`) → role (403 `FORBIDDEN`) → request validation (400) → then, inside the service: existence (404) → ownership (403) → state conflicts (409).

### 1.3 Sessions, cookies and CSRF (ADR-007, ADR-014)

| Cookie       | Value                                        | Attributes                                                   | Readable by JS  |
| ------------ | -------------------------------------------- | ------------------------------------------------------------ | --------------- |
| `tb_session` | JWT (`sub`, `role`, `jti`, `exp`)            | `HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=3600` | No              |
| `tb_csrf`    | `<random>.<HMAC(CSRF_SECRET, random + jti)>` | `Secure; SameSite=Strict; Path=/; Max-Age=3600`              | Yes (by design) |

- **Set** by `POST /api/auth/login`. `GET /api/auth/me` re-issues `tb_csrf` if it's missing or not valid for the current session (e.g. left over from an earlier session). **Cleared** by `POST /api/auth/logout` (both cookies, `Max-Age=0`, on the same paths they were set on).
- **Authenticated state-changing requests** (POST/PUT/DELETE except register/login/logout) must send `X-CSRF-Token: <value of tb_csrf>`. The server checks: header present; header equals cookie (`crypto.timingSafeEqual`); and `HMAC-SHA256(CSRF_SECRET, r + "." + jti)` recomputed with the `jti` of the session that `authenticate` just verified matches the token's signature (constant-time). A missing, mismatched, forged or other-session token → 403 `CSRF_REJECTED`, state unchanged.
- **Origin check** on every POST/PUT/PATCH/DELETE (including register, login, logout): if an `Origin` header is present and not exactly equal to `APP_ORIGIN` (the configured frontend origin, required and validated at startup) → 403 `CSRF_REJECTED`. Requests without `Origin` (non-browser clients such as curl) pass this layer; they can't carry a victim's cookies cross-site anyway.
- **GET requests never change state**, so they need no CSRF token.
- The JWT never appears in a response body or in JavaScript-readable storage.
- Manual testing with curl: log in with a cookie jar (`-c jar -b jar`), then send `-H "X-CSRF-Token: <tb_csrf value from the jar>"` on POST/PUT/DELETE. Documented in the README in Phase 9.

### 1.4 Path IDs

UUIDs. A non-UUID returns the resource's 404 code (ADR-013).

### 1.5 Data types

- Money: string with two decimals, e.g. `"49.99"`. Accepted in requests as a JSON number or numeric string, ≥ 0, ≤ 99 999 999.99, at most 2 decimals.
- Counts (`tickets`, `seats`, `seatsAvailable`): JSON integers only (AMB-11).
- Request dates: ISO 8601 date-time **with** offset or `Z` (AMB-10).

### 1.6 Rate limits (implemented in Phase 4)

Per client IP, in memory (one process), with draft-8 `RateLimit` / `RateLimit-Policy` headers and `Retry-After` on 429:

| Limiter     | Applies to                                                             | Default            | Setting               |
| ----------- | ---------------------------------------------------------------------- | ------------------ | --------------------- |
| API         | every `/api` request                                                   | 300 per 15 minutes | `API_RATE_LIMIT_MAX`  |
| Credentials | `POST /api/auth/register` and `POST /api/auth/login`, counted together | 10 per minute      | `AUTH_RATE_LIMIT_MAX` |

Behind a reverse proxy, set `TRUST_PROXY` to your proxies (hop count or addresses) so the limit applies to the client's IP; nothing is trusted by default and catch-alls are refused (ADR-017).

**Request ids (ADR-018).** Every response has an `X-Request-Id` header (a well-formed incoming id is kept, otherwise a UUID is generated). Quote it when reporting a problem; logs carry the same id.

### 1.7 Configurable defensive limits (ADR-015)

These are **not assessment requirements**. They're configurable input-sanity limits whose maximum allowed values match database CHECK ceilings, so configuration can never conflict with the database.

| Setting                   | Default   | Allowed config range | Effect                                                                                                                       |
| ------------------------- | --------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `MAX_TICKETS_PER_BOOKING` | 100 000   | 1 – 1 000 000        | `tickets` above it → 400 `VALIDATION_ERROR`                                                                                  |
| `MAX_SEATS_PER_EVENT`     | 1 000 000 | 1 – 1 000 000 000    | `seatsAvailable` at creation or `seats` in add-seats above it → 400; resulting capacity above it → 409 `SEAT_LIMIT_EXCEEDED` |

The assessment rule "tickets must not exceed the seats available" is separate and always applies (409 `INSUFFICIENT_SEATS`).

---

## 2. Resource shapes

### User

```json
{
  "id": "uuid",
  "name": "Asha Rao",
  "email": "asha@example.com",
  "role": "user",
  "createdAt": "..."
}
```

Never includes `passwordHash`.

### Event

```json
{
  "id": "uuid",
  "code": "ROCK-2027",
  "name": "Rock Night",
  "venueId": "uuid",
  "venue": "Wankhede Stadium",
  "city": "Mumbai",
  "category": "concert",
  "startsAt": "2027-03-01T14:00:00.000Z",
  "ticketPrice": "49.99",
  "seatsAvailable": 120,
  "createdAt": "...",
  "updatedAt": "..."
}
```

Deleted events are never returned by event endpoints. `venue` is the venue's name; with `city` it tells apart venues with the same name (ADR-019). A booking's `event` summary carries `venue` and `city` too.

### Booking

```json
{
  "id": "uuid",
  "tickets": 2,
  "unitPrice": "49.99",
  "totalPrice": "99.98",
  "status": "confirmed",
  "bookedAt": "...",
  "cancelledAt": null,
  "cancellable": true,
  "event": {
    "id": "uuid",
    "code": "ROCK-2027",
    "name": "Rock Night",
    "venue": "City Arena",
    "category": "concert",
    "startsAt": "...",
    "removed": false
  }
}
```

- `cancellable` = `status === "confirmed" && event.startsAt > now` (server clock). Deletion doesn't affect it.
- Phase 14 (ADR-027) adds `cancelledTickets`, `confirmedTickets` (= `tickets − cancelledTickets`), `confirmedTotal` (two-decimal string, unit price × confirmed tickets) and `cancellations: [{ "tickets", "value", "cancelledAt" }]`, oldest first. `tickets`, `unitPrice` and `totalPrice` stay as booked.
- `event.removed` = the event was soft-deleted. A removed event's confirmed booking stays `confirmed` and remains cancellable until the event's start time (ADR-006).

---

## 3. Auth

### 1. `POST /api/auth/register` — FR-AUTH-01, FR-AUTH-05

- Auth: none. Origin check. Rate limit: auth limiter.
- Body: `name` (string, trimmed, 1–100), `email` (valid, ≤ 254, trimmed, lowercased), `password` (at least 8 characters and at most 72 **bytes** in UTF-8: bcrypt ignores everything after 72 bytes, EC-AUTH-06). Unknown fields, including `role`, are stripped; the user is always `role: "user"`.
- 201: `{ "data": { "user": User } }`. Sets no cookies; the frontend logs in next.
- Errors: 400 `VALIDATION_ERROR`/`INVALID_JSON`, 403 `CSRF_REJECTED` (bad Origin), 409 `EMAIL_TAKEN`, 429.

### 2. `POST /api/auth/login` — FR-AUTH-02, FR-AUTH-03

- Auth: none. Origin check. Rate limit: auth limiter.
- Body: `email` (same normalisation as register), `password` (1 character to 72 bytes).
- 200: `{ "data": { "user": User, "expiresAt": "ISO" } }` and `Set-Cookie: tb_session=…`, `Set-Cookie: tb_csrf=…`. **No token in the body.**
- Errors: 400, 401 `INVALID_CREDENTIALS`, 403 `CSRF_REJECTED` (bad Origin), 429.

### 13. `GET /api/auth/me` — supporting

- Auth: session.
- 200: `{ "data": { "user": User, "expiresAt": "ISO" } }`; re-issues `tb_csrf` if missing.
- Errors: 401 (the SPA treats this as "not logged in").

### 14. `POST /api/auth/logout` — supporting

- Auth: none required (works with an expired session). Origin check.
- 204; clears `tb_session` and `tb_csrf`.
- Note: the JWT remains valid until expiry if it was copied elsewhere; HttpOnly prevents scripts from copying it, and expiry is 1 h (ADR-007).

---

## 4. Events

**Implemented in Phase 5** (`backend/src/modules/events`). Notes:

- No pagination and no client-chosen sorting (AMB-20, confirmed 2026-12-11): list and search return every match, ordered by `startsAt`, then `name`, then `id`. `GET /api/events/:id` was added in Phase 7, test-first, because the event details page needs it (developer decision 2026-12-11: add it only if a frontend page needs it).
- Search escapes the LIKE wildcards `%` and `_` (and `\`), because Prisma's `contains` doesn't. All queries are parameterised.
- Update and delete are single conditional `UPDATE`s (`WHERE id = $1 AND deleted_at IS NULL [AND starts_at > now]`), so the deleted and started checks can't race with the write. If nothing matched, a lookup chooses between 404 and 409.
- Validation (400) runs before any lookup; a malformed `:id` is a 404 before any query (ADR-013).

All require a valid session (401 otherwise). Unsafe methods also require the CSRF token.

### 4. `GET /api/events` — FR-EVT-03

- Role: any.
- 200: `{ "data": Event[] }` — not deleted, `startsAt > now`, ordered by `startsAt` then `name`; sold-out events included; empty → `[]`.

### 5. `GET /api/events/search` — FR-EVT-04

- Role: any. Query params (optional, AND-combined):

  | Param      | Rule                      | Matching                                                  |
  | ---------- | ------------------------- | --------------------------------------------------------- |
  | `name`     | string 1–150              | case-insensitive substring; `%` and `_` matched literally |
  | `venue`    | string 1–150              | case-insensitive substring of the venue's name            |
  | `category` | enum                      | exact                                                     |
  | `from`     | ISO date-time with offset | `startsAt >= from`                                        |
  | `to`       | ISO date-time with offset | `startsAt <= to`                                          |
  | `minPrice` | money                     | `ticketPrice >= minPrice`                                 |
  | `maxPrice` | money                     | `ticketPrice <= maxPrice`                                 |

  `from <= to` and `minPrice <= maxPrice` or 400. Unknown params ignored. Always restricted to upcoming, non-deleted events.

- 200: `{ "data": Event[] }`, same ordering as the list.

### 3. `POST /api/events` — FR-EVT-02, FR-EVT-07

- Role: admin. CSRF token required.
- Body (all required except `code`): `code` (optional; trimmed, uppercased, `^[A-Z0-9-]{2,30}$`; left out → the server assigns the next `EVT-000123`, ADR-020; `EVT-` followed by digits is reserved → 400 field `code`), `name` (1–150), the venue as **either** `venueId` (UUID of an active venue) **or** `newVenue: { name (1–150), city (1–80) }` (trimmed, inner spaces collapsed; reuses an existing venue with the same name and city ignoring case, otherwise saved in the same transaction), `category` (enum), `startsAt` (> now), `ticketPrice` (money), `seatsAvailable` (integer 0 – `MAX_SEATS_PER_EVENT`).
- 201: `{ "data": Event }`.
- Errors: 400 (field `venueId` when neither or both venue fields are given, or the venue is unknown or inactive; `newVenue` when it matches an inactive venue), 401, 403, 409 `EVENT_CODE_TAKEN` (also when the code belongs to a deleted event: "Event code ROCK-2027 is already used by an existing or removed event."; reported first when the venue is also occupied), 409 `VENUE_UNAVAILABLE` ("Wankhede Stadium, Mumbai already has an event on 2027-03-01."; one active event per venue per India date, ADR-019).

### 15. `GET /api/events/:id` — event details page (Phase 7)

- Auth: session, any role. GET, so no CSRF token.
- 200: `{ "data": Event }` (same Event shape as the list). Events that have already started are returned too, so the page can say that booking is closed.
- 404 `EVENT_NOT_FOUND`: unknown id, malformed id (ADR-013) or soft-deleted event (ADR-006). 401 without a session.
- `/api/events/search` is registered before `/:id`, so it still reaches search.
- Tests: `backend/tests/integration/events-get.test.ts` (7).

### 6. `PUT /api/events/:id` — FR-EVT-05, FR-EVT-07

- Role: admin. CSRF token required.
- Body: non-empty subset of `code`, `name`, `venueId` **or** `newVenue`, `category`, `startsAt`, `ticketPrice` (same rules as create). `seatsAvailable` is rejected with 400 pointing to add-seats (AMB-12).
- Rules: not found/deleted → 404; started → 409 `EVENT_STARTED`; new `startsAt` must be > now; own code OK; any other event's code (including deleted) → 409; a reserved `EVT-<digits>` code other than the event's own → 400 (unknown event → 404 first). A new venue or start time must leave the venue free on that India date, other than this event itself → else 409 `VENUE_UNAVAILABLE`. Existing bookings keep their prices.
- 200: `{ "data": Event }`.

### 7. `DELETE /api/events/:id` — FR-EVT-06

**Events with bookings (Phase 5 review of the assignment).** The assignment only says "delete an event". It also requires every booking to be stored with its user, event and price, and only the owner may cancel a booking. A hard delete would either break the bookings' foreign key (`ON DELETE RESTRICT` makes it fail) or erase booking history. So deletion is a soft delete (AMB-07, ADR-006): the event row stays with `deleted_at` set, no booking is changed or cancelled, and owners can still cancel before the start time (Phase 6).

- Role: admin. CSRF token required.
- Soft delete; allowed for past and future events. **Existing bookings are not cancelled**: they stay `confirmed`, owners may cancel them before the start time, and seats return to the hidden event. The event's code stays reserved permanently.
- 204.
- Errors: 401, 403, 404 `EVENT_NOT_FOUND` (including already deleted).

---

## 5. Inventory

**Implemented in Phase 5** (`backend/src/modules/inventory`): one transaction that locks the event row (`SELECT … FOR UPDATE`), sums its confirmed tickets, runs the pure `assertCanAddSeats` on the locked row, then runs `UPDATE … SET seats_available = seats_available + n`. "Total seats" is the computed capacity (ADR-004, Phase 5 confirmation). A concurrency test shows the lock keeps racing additions within `MAX_SEATS_PER_EVENT`; with the lock removed, the same test failed.

### 9. `POST /api/events/:id/add-seats` — FR-BKG-02

- Role: admin. CSRF token required.
- Body: `{ "seats": integer 1 – MAX_SEATS_PER_EVENT }`.
- One transaction with the event row locked; allowed for sold-out events.
- 200: `{ "data": Event }`.
- Errors: 400, 401, 403, 404 `EVENT_NOT_FOUND`, 409 `EVENT_STARTED`, 409 `SEAT_LIMIT_EXCEEDED`.

---

## 6. Bookings

**Implemented in Phase 6** (`backend/src/modules/bookings`, seat writes in `modules/inventory`). Notes:

- Check order for booking: session (401) → CSRF (403) → role (403 `FORBIDDEN` for admins) → `tickets` (400) → id format (404) → under the event lock: missing/deleted (404) → started (409) → seats (409). For cancel: session → CSRF → id format (404) → booking exists (404) → under the locks: owner (403) → status (409) → started (409).
- `INSUFFICIENT_SEATS` messages: "Only N seats are available for this event.", "Only 1 seat is available for this event.", "This event is sold out." The conditional-update safeguard, reachable only if the lock were bypassed, says "Not enough seats are available for this event."
- Transaction and locking details, and the concurrency evidence: ADR-003 "Implementation and verification (Phase 6)".

### 8. `POST /api/events/:id/book` — FR-BKG-01, 05, 06, 07

- Role: `user` only; admins get 403 `FORBIDDEN` (AMB-18 revised 2026-12-11). CSRF token required.
- Body: `{ "tickets": integer }`, 1 ≤ tickets ≤ `MAX_TICKETS_PER_BOOKING` (defensive limit); "≤ seats available" is checked under the row lock.
- One transaction: lock event; check deleted (404), started (409), seats (409); conditional decrement; insert booking with the price snapshot.
- 201: `{ "data": Booking }`.
- Errors: 400 (state unchanged), 401, 403 `CSRF_REJECTED`, 404 `EVENT_NOT_FOUND`, 409 `EVENT_STARTED`, 409 `INSUFFICIENT_SEATS` ("Only 3 seats are available for this event." / "This event is sold out.").

### 10. `GET /api/bookings/me` — FR-BKG-03

- Role: any. Caller's bookings only, both statuses, including removed events; newest `bookedAt` first.
- 200: `{ "data": Booking[] }`.

### 11. `POST /api/bookings/:id/cancel` — FR-BKG-04, FR-BKG-08

- Role: owner only (admins get no exception). CSRF token required. Body (Phase 14, ADR-027): optional `{ "tickets": n }`; without it every still-confirmed ticket is cancelled.
- One transaction: lock event, lock booking, revalidate owner/status/deletion/start time, conditional cancel, restore seats once.
- 200: `{ "data": Booking }` (`status: "cancelled"`, `cancellable: false`).
- Errors: 401, 403 `CSRF_REJECTED`, 400 `VALIDATION_ERROR` (`tickets` not a whole number from 1 to `MAX_TICKETS_PER_BOOKING`), 404 `BOOKING_NOT_FOUND`, 403 `NOT_BOOKING_OWNER`, 409 `BOOKING_ALREADY_CANCELLED`, 409 `EVENT_STARTED`, 409 `TOO_MANY_TICKETS` (more than are still confirmed).
- A partial cancel returns `status: "confirmed"` with the reduced `confirmedTickets`; the cancel that takes the last ticket returns `status: "cancelled"`.

---

## 7. Operational

### 12. `GET /api/health` — optional

- Auth: none. 200 `{ "data": { "status": "ok" } }` after `SELECT 1`; 503 `SERVICE_UNAVAILABLE` if the DB is unreachable. Exposes no data.

---

## 7a. Venues (enhancement, ADR-019)

### 16. `GET /api/venues` — FR-VEN-01, FR-VEN-04

- Role: admin (403 for customers). A read: no CSRF token.
- Query (optional): `startsAt` (ISO date-time with offset) and `excludeEventId` (UUID, the event being edited).
- 200: `{ "data": [{ "id", "name", "city", "occupied" }] }` — every **active** venue, listed and added, ordered by city then name. `occupied` is true when another active event (not `excludeEventId`) is at the venue on the India date of `startsAt`; always false without `startsAt`. It uses the same expression as the unique index, so the form and the rule agree. The server still decides on create/update.
- Errors: 400 (malformed or repeated `startsAt`, non-UUID `excludeEventId`), 401, 403.

## 7b. Live seat counts (enhancement, ADR-022)

### 17. `GET /api/live/seats` — FR-LIVE-01

- Role: any signed-in user (session cookie). A read: no CSRF token.
- 200 `text/event-stream` (Server-Sent Events), `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`. Frames:
  - `event: snapshot` — `[{ "id", "seatsAvailable" }]` for every upcoming, non-deleted event; sent first, and again after the server lost and regained its database listener.
  - `event: seats` — `{ "id", "seatsAvailable", "removed" }` after each committed change.
  - `event: waitlist` (Phase 14, ADR-028) — the signed-in account's own entries, `WaitlistEntry[]` exactly as `GET /api/waitlist/me`; sent after the first snapshot, after every resync, and after each committed change to an entry of this account or to any entry on an event where it has one.
  - comment `: ping` every 25 s; `retry: 5000`.
- The stream ends after `LIVE_STREAM_MAX_SECONDS`; EventSource reconnects and the session is checked again.
- Errors (JSON envelope, before the stream starts): 401 `UNAUTHENTICATED`; 429 `TOO_MANY_STREAMS` (per user); 503 `LIVE_UNAVAILABLE` (server total).

## 7c. Waitlist (V2 Phase 11, ADR-023, ADR-024)

A waitlist notification tells the earliest waiting customer that seats are available. **It is not a reservation**: nothing is held, anyone may book meanwhile, and the customer books with endpoint 8 as usual. Admins may join, view and leave, but cannot book (AMB-18), so they are never notified (AMB-36). There is **no endpoint that sends email**.

**WaitlistEntry**

```json
{
  "id": "uuid",
  "status": "waiting | notified | booked | expired | left | closed",
  "position": 2,
  "notificationEligible": true,
  "joinedAt": "2027-03-01T10:00:00.000Z",
  "notifiedAt": null,
  "notificationExpiresAt": null,
  "event": { "id", "code", "name", "venue", "city", "category", "startsAt", "removed" }
}
```

- `position` — only for a customer's `waiting` entry: 1 + waiting entries of customer accounts for the same event that joined earlier (admin entries are not counted). `null` otherwise, and always `null` for admins.
- `notificationEligible` — `true` for customer accounts, `false` for admins (the account's current role).
- `notificationExpiresAt` — when the current window ends (`notified` entries; kept on `booked`/`expired` entries that were notified).
- `event` — the same summary as in Booking responses.

### 18. `POST /api/events/:id/waitlist` — FR-WL-01

- Session + CSRF token; role user **or** admin. Body ignored.
- 201 `{ "data": WaitlistEntry }` with `status: "waiting"`.
- Checks under the event row lock, in order: 404 `EVENT_NOT_FOUND` (unknown, removed or non-UUID) → 409 `EVENT_STARTED` → 409 `SEATS_AVAILABLE` ("This event isn't sold out, so there's no waitlist right now.") → 409 `ALREADY_ON_WAITLIST` → 409 `WAITLIST_LIMIT_EXCEEDED` (more than `WAITLIST_MAX_ACTIVE_PER_USER` active entries).

### 19. `GET /api/waitlist/me` — FR-WL-02

- Session; any role. 200 `{ "data": WaitlistEntry[] }`, own entries only, newest first, all statuses.

### 20. `DELETE /api/waitlist/:id` — FR-WL-02

- Session + CSRF token; any role; owner only. 204 No Content.
- 404 `WAITLIST_ENTRY_NOT_FOUND` (unknown or non-UUID) → 403 `NOT_WAITLIST_OWNER` → 409 `WAITLIST_ENTRY_NOT_ACTIVE` (already booked, expired, left or closed). Leaving a `notified` entry lets the next customer be notified.

New error codes: `SEATS_AVAILABLE`, `ALREADY_ON_WAITLIST`, `WAITLIST_LIMIT_EXCEEDED`, `WAITLIST_ENTRY_NOT_ACTIVE` (409), `NOT_WAITLIST_OWNER` (403), `WAITLIST_ENTRY_NOT_FOUND` (404). Existing endpoints keep their contracts; booking (8), cancellation (11) and add-seats (9) additionally record a wake-up for the waitlist inside their transaction, invisible to clients.

## 7d. Admin analytics (V2 Phase 13, ADR-026)

Admin-only, read-only. **Booking value, not revenue**: there is no payment gateway, so these figures never mean money collected or refunded. Every response states its range and time zone; every block names its time basis.

**Common query parameters** (all optional; unknown parameters are ignored):

| Parameter     | Format                                         | Default / rule                                                                                                                                                                                               |
| ------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `from`, `to`  | `YYYY-MM-DD` (India calendar dates, inclusive) | Both missing: the last 30 India days including today. Only `from`: `to` = today. Only `to`: `from` = `to` − 29 days. `from` after `to` → 400; more than `ANALYTICS_MAX_RANGE_DAYS` days (default 366) → 400. |
| `eventId`     | UUID                                           | Only this event. Unknown id → empty results (200); malformed → 400.                                                                                                                                          |
| `venueId`     | UUID                                           | Only events at this venue. Combined with `eventId` as AND.                                                                                                                                                   |
| `granularity` | `day`, `week`, `month`                         | Trends only; default `day`.                                                                                                                                                                                  |

`range` in every response: `{ "from": "2026-12-01", "to": "2026-12-10", "timeZone": "Asia/Kolkata" }`. Day `D` covers `[D 00:00 IST, D+1 00:00 IST)`, computed in SQL with `AT TIME ZONE 'Asia/Kolkata'` on the boundaries (the timestamp columns are compared directly, so indexes apply). Money: two-decimal strings. Rates: numbers rounded to 1 decimal, or `null` when the denominator is 0.

### 21. `GET /api/admin/analytics/overview` — FR-AN-03

```json
{
  "data": {
    "range": { "from": "2026-12-01", "to": "2026-12-10", "timeZone": "Asia/Kolkata" },
    "bookingsMade": {
      "basis": "booked_at",
      "bookings": 4,
      "tickets": 9,
      "grossValue": "540.00",
      "cancelled": { "bookings": 1, "tickets": 2, "value": "100.00" },
      "stillConfirmed": { "bookings": 3, "tickets": 7, "value": "440.00" },
      "netValue": "440.00",
      "cancellationRate": 25.0
    },
    "cancellationsMade": {
      "basis": "cancelled_at",
      "cancellations": 2,
      "tickets": 3,
      "value": "150.00"
    }
  }
}
```

`bookingsMade` is the cohort of bookings with `booked_at` in the range, with each booking's status as of now. `netValue` = `grossValue` − `cancelled.value` of that cohort (= `stillConfirmed.value`). `cancellationRate` = `cancelled.bookings` / `bookings` × 100. `cancellationsMade` uses `cancelled_at` and is **not** subtracted from anything.

### 22. `GET /api/admin/analytics/events` — FR-AN-04

`{ "data": { "range": …, "events": [EventPerformance] } }`, ordered by start time. An event is listed when it matches the filters and either had a booking made in the range or starts within the range (AMB-38); removed events are included.

```json
{
  "id": "uuid",
  "code": "EVT-000123",
  "name": "Rock Night",
  "venue": "City Arena",
  "city": "Mumbai",
  "startsAt": "2027-03-01T14:00:00.000Z",
  "removed": false,
  "bookings": 3,
  "tickets": 7,
  "grossValue": "350.00",
  "cancelledBookings": 1,
  "cancelledValue": "100.00",
  "confirmedTickets": 12,
  "capacity": 20,
  "occupancy": 60.0
}
```

The first five figures are the range's booking cohort; `confirmedTickets`, `capacity` (= `seats_available` + confirmed tickets) and `occupancy` (= confirmed / capacity × 100, `null` if capacity is 0) are current, whatever the range.

### 23. `GET /api/admin/analytics/trends` — FR-AN-05

`{ "data": { "range": …, "granularity": "week", "buckets": [Bucket] } }`, one bucket per day, Monday-week or month touching the range, zero-filled. The first and last bucket are clipped to the range and say so in `start`/`end`.

```json
{
  "start": "2026-12-01",
  "end": "2026-12-06",
  "bookingsMade": { "bookings": 2, "tickets": 5, "value": "250.00" },
  "cancellationsMade": { "cancellations": 1, "tickets": 2, "value": "100.00" }
}
```

### 24. `GET /api/admin/analytics/waitlist` — FR-AN-06

```json
{ "data": { "range": …,
  "customers": { "joined": 12, "notificationsSent": 5, "bookedAfterNotification": 2,
                 "windowsExpired": 3, "currentlyWaiting": 4, "conversionRate": 40.0 },
  "admins": { "joined": 1 } } }
```

Customers and admins are told apart by the account's current role. `joined`: entries with `joined_at` in the range. `notificationsSent`: availability emails (`waitlist_tickets_available`) with status `sent` for customer entries notified (`notified_at`) in the range; with `EMAIL_PROVIDER=log` an email counts as sent although nothing left the machine. `bookedAfterNotification`: of those, entries that ended `booked`. `windowsExpired`: customer entries notified in the range that are now `expired`. `currentlyWaiting`: customer entries `waiting` now (event and venue filters apply, the date range does not). `conversionRate` = `bookedAfterNotification` / `notificationsSent` × 100.

**Errors:** 400 `VALIDATION_ERROR` (field details), 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, 503 `SERVICE_UNAVAILABLE` as everywhere.

## 8. Endpoint ↔ requirement map

| Endpoint                                | Requirements              | Key edge cases                                          |
| --------------------------------------- | ------------------------- | ------------------------------------------------------- |
| POST /api/auth/register                 | FR-AUTH-01, 05, 06        | EC-AUTH-01…09                                           |
| POST /api/auth/login                    | FR-AUTH-02, 03            | EC-AUTH-10…13                                           |
| GET /api/events                         | FR-EVT-03                 | EC-LST-01…04                                            |
| GET /api/events/search                  | FR-EVT-04                 | EC-SRC-01…13                                            |
| POST /api/events                        | FR-EVT-01, 02, 07         | EC-EVT-01…13                                            |
| PUT /api/events/:id                     | FR-EVT-05, 07             | EC-EVT-14…20                                            |
| DELETE /api/events/:id                  | FR-EVT-06                 | EC-EVT-21…27                                            |
| POST /api/events/:id/add-seats          | FR-BKG-02                 | EC-SEAT-01…07                                           |
| POST /api/events/:id/book               | FR-BKG-01, 05, 06, 07     | EC-BKG-01…21                                            |
| GET /api/bookings/me                    | FR-BKG-03                 | EC-ME-01…07                                             |
| POST /api/bookings/:id/cancel           | FR-BKG-04, 08             | EC-CAN-01…11                                            |
| POST/PUT /api/events (venue rules)      | FR-VEN-02, 03, 05         | EC-VEN-01…14                                            |
| GET /api/venues                         | FR-VEN-01, 04             | EC-VEN-15…17                                            |
| GET /api/live/seats                     | FR-LIVE-01                | live-seats and live-feed-resilience tests               |
| POST /api/events/:id/waitlist           | FR-WL-01                  | EC-WL-01…08                                             |
| GET /api/waitlist/me                    | FR-WL-02                  | EC-WL-09…10                                             |
| DELETE /api/waitlist/:id                | FR-WL-02, 04              | EC-WL-11…14                                             |
| GET /api/admin/analytics/*              | FR-AN-01…07               | EC-AN-01…16                                             |
| GET /api/auth/me, POST /api/auth/logout | FR-AUTH-03 (supporting)   | session/CSRF tests                                      |
| all protected                           | FR-AUTH-03, 04, NFR-05…09 | EC-MW-01…10 (cookie-based session and CSRF), EC-X-01…06 |
