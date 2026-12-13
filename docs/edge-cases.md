# Edge-Case Matrix

Authentication is cookie-based (ADR-007): "token" in this matrix means the JWT carried in the HttpOnly `tb_session` cookie, not an `Authorization` header.

Expected outcomes use the default status codes proposed in `docs/assumptions.md` (AMB-16): `400` invalid input, `401` unauthenticated, `403` forbidden, `404` not found, `409` conflict with current state, `429` rate limited, `500` unexpected. They are finalised in Phase 2.

"State unchanged" means: no row created, updated or deleted, and seats available identical before and after.

Every row is a candidate test. Rows marked ★ are mandatory tests because they cover an explicit assignment rule.

---

## 1. Authentication — register / login

| ID           | Scenario                                                                 | Expected                                                                                                                               |
| ------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| EC-AUTH-01 ★ | Valid registration                                                       | 201, user returned without password/hash, role USER                                                                                    |
| EC-AUTH-02   | Email already registered                                                 | 409, clear message                                                                                                                     |
| EC-AUTH-03   | Same email with different case / surrounding spaces                      | 409 (emails normalised)                                                                                                                |
| EC-AUTH-04   | Missing email / password / name                                          | 400 with field details                                                                                                                 |
| EC-AUTH-05   | Invalid email format                                                     | 400                                                                                                                                    |
| EC-AUTH-06   | Password shorter than minimum (8) or overly long (> 72 bytes for bcrypt) | 400                                                                                                                                    |
| EC-AUTH-07 ★ | Payload includes `role: "ADMIN"`                                         | Created as USER (or 400); never ADMIN                                                                                                  |
| EC-AUTH-08   | Unknown extra fields                                                     | Ignored / stripped                                                                                                                     |
| EC-AUTH-09   | Malformed JSON body                                                      | 400, not 500                                                                                                                           |
| EC-AUTH-10 ★ | Login with correct credentials                                           | 200 with user (incl. role); JWT set only in the HttpOnly `tb_session` cookie plus the `tb_csrf` cookie; no token in the body (ADR-007) |
| EC-AUTH-11   | Wrong password                                                           | 401, generic message                                                                                                                   |
| EC-AUTH-12   | Unknown email                                                            | 401, same generic message as wrong password (no user enumeration)                                                                      |
| EC-AUTH-13   | Repeated failed logins beyond limit                                      | 429                                                                                                                                    |
| EC-AUTH-14   | Database unavailable during register/login                               | 500 generic, no stack trace                                                                                                            |

## 2. Authentication middleware (all protected routes)

| ID         | Scenario                                                                                                                           | Expected                                                                             |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| EC-MW-01 ★ | No `tb_session` session cookie                                                                                                     | 401                                                                                  |
| EC-MW-02   | Session cookie value is not a well-formed JWT                                                                                      | 401                                                                                  |
| EC-MW-03   | Token signed with a different secret / tampered payload                                                                            | 401                                                                                  |
| EC-MW-04   | Expired token                                                                                                                      | 401                                                                                  |
| EC-MW-05   | Token valid but user since deleted                                                                                                 | 401                                                                                  |
| EC-MW-06 ★ | Regular user calls admin-only route                                                                                                | 403                                                                                  |
| EC-MW-07   | Token with `alg: none`                                                                                                             | 401 (algorithm pinned)                                                               |
| EC-MW-08   | Role in token is stale (user demoted)                                                                                              | Role is read from the DB on each request (ADR-007); the demotion applies immediately |
| EC-MW-09 ★ | Authenticated POST/PUT/DELETE without `X-CSRF-Token`, with a header ≠ `tb_csrf` cookie, or with a token signed for another session | 403 `CSRF_REJECTED`, state unchanged (ADR-014)                                       |
| EC-MW-10   | State-changing request with an `Origin` other than the configured frontend origin                                                  | 403 `CSRF_REJECTED`, state unchanged (ADR-014)                                       |

## 3. Events — create / update / delete

| ID          | Scenario                                                           | Expected                                                                         |
| ----------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| EC-EVT-01 ★ | Admin creates valid event                                          | 201, all fields returned                                                         |
| EC-EVT-02 ★ | Create with an existing code                                       | 409, state unchanged                                                             |
| EC-EVT-03   | Create with existing code in different case (`rock-1` vs `ROCK-1`) | 409 (AMB-05)                                                                     |
| EC-EVT-04   | Two concurrent creates with the same new code                      | Exactly one 201, the other 409 (DB unique index; not 500)                        |
| EC-EVT-05   | Missing any required field                                         | 400                                                                              |
| EC-EVT-06   | Empty / whitespace-only name, venue or code                        | 400                                                                              |
| EC-EVT-07   | Category not in allowed set                                        | 400                                                                              |
| EC-EVT-08   | Negative price; price with > 2 decimals; non-numeric price         | 400                                                                              |
| EC-EVT-09   | Price = 0 (free event)                                             | 201 (AMB-08)                                                                     |
| EC-EVT-10   | Seats negative or non-integer                                      | 400                                                                              |
| EC-EVT-11   | Seats = 0 at creation                                              | 201, event is sold out                                                           |
| EC-EVT-12   | Date in the past / invalid date string / missing timezone          | 400 (AMB-09, AMB-10)                                                             |
| EC-EVT-13   | Regular user creates / updates / deletes                           | 403, state unchanged                                                             |
| EC-EVT-14 ★ | Update to another event's code                                     | 409, state unchanged                                                             |
| EC-EVT-15 ★ | Update keeping its own code                                        | 200                                                                              |
| EC-EVT-16   | Update non-existent ID                                             | 404                                                                              |
| EC-EVT-17   | Malformed ID (not a UUID)                                          | 404 `EVENT_NOT_FOUND` (ADR-013)                                                  |
| EC-EVT-18   | Update price after bookings exist                                  | 200; existing bookings keep old total price                                      |
| EC-EVT-19   | Update seats directly via PUT                                      | Per AMB-12 (not allowed via PUT)                                                 |
| EC-EVT-20   | Update date of an event to the past                                | 400                                                                              |
| EC-EVT-21   | Delete non-existent event                                          | 404                                                                              |
| EC-EVT-22 ★ | Delete event that has confirmed bookings                           | Soft-deleted; bookings preserved and still listed for their owners               |
| EC-EVT-23   | Delete then book the same event                                    | 404                                                                              |
| EC-EVT-24   | Delete twice                                                       | Second → 404                                                                     |
| EC-EVT-25   | Update or add seats to a deleted event                             | 404                                                                              |
| EC-EVT-26   | Deleted event in list/search                                       | Never returned                                                                   |
| EC-EVT-27   | New event reuses code of a deleted event                           | 409 `EVENT_CODE_TAKEN`; deleted events' codes are reserved permanently (ADR-006) |
| EC-EVT-28   | Create without a code (ADR-020)                                    | 201 with a generated `EVT-000123`; numbers increase                              |
| EC-EVT-29   | 10 concurrent creates without a code                               | 10 distinct codes (sequence)                                                     |
| EC-EVT-30   | Client sends `EVT-<digits>` (any case, spaces) on create or update | 400 field `code` "reserved"; an update repeating its own code → 200              |
| EC-EVT-31   | A create fails after taking a number                               | The number is skipped (gaps are allowed)                                         |
| EC-EVT-32   | Reserved code sent to an unknown event                             | 404 `EVENT_NOT_FOUND`                                                            |

## 4. Events — list / search

| ID          | Scenario                                                               | Expected                            |
| ----------- | ---------------------------------------------------------------------- | ----------------------------------- |
| EC-LST-01 ★ | Mix of past and future events                                          | Only future events, soonest first   |
| EC-LST-02   | Event starting exactly now                                             | Excluded (BR-03)                    |
| EC-LST-03   | No events                                                              | 200 `[]`                            |
| EC-LST-04   | Sold-out upcoming event                                                | Included, shown as sold out         |
| EC-SRC-01 ★ | Search by partial name, any case                                       | Matching upcoming events            |
| EC-SRC-02 ★ | Search by venue                                                        | Matching                            |
| EC-SRC-03 ★ | Search by category                                                     | Exact category match                |
| EC-SRC-04 ★ | Date range (from only, to only, both)                                  | Inclusive bounds                    |
| EC-SRC-05 ★ | Price range (min only, max only, both)                                 | Inclusive bounds                    |
| EC-SRC-06   | Multiple filters combined                                              | AND semantics                       |
| EC-SRC-07   | No filters                                                             | Same as upcoming list               |
| EC-SRC-08   | `minPrice > maxPrice` or `from > to`                                   | 400                                 |
| EC-SRC-09   | Non-numeric price, invalid date, unknown category                      | 400                                 |
| EC-SRC-10   | Name containing `%`, `_`, quotes                                       | Treated literally; no SQL injection |
| EC-SRC-11   | Date range entirely in the past                                        | `[]` (AMB-04)                       |
| EC-SRC-13 ★ | List/search without token                                              | 401 (AMB-01)                        |
| EC-SRC-12   | Route ordering: `/api/events/search` not captured by `/api/events/:id` | Search handler is hit               |

## 5. Booking — `POST /api/events/:id/book`

| ID          | Scenario                                                 | Expected                                                      |
| ----------- | -------------------------------------------------------- | ------------------------------------------------------------- |
| EC-BKG-01 ★ | Valid booking                                            | 201; seats −n; booking `confirmed`, totalPrice = price × n    |
| EC-BKG-02 ★ | tickets = 0                                              | 400, state unchanged                                          |
| EC-BKG-03 ★ | tickets negative                                         | 400, state unchanged                                          |
| EC-BKG-04 ★ | tickets = 1.5                                            | 400, state unchanged                                          |
| EC-BKG-05   | tickets = `"2"` (string), `null`, `true`, array, missing | 400, state unchanged                                          |
| EC-BKG-06 ★ | tickets > seats available                                | 409 with remaining seats, state unchanged                     |
| EC-BKG-07 ★ | tickets = seats available exactly                        | 201; seats = 0                                                |
| EC-BKG-08   | Event sold out (seats 0)                                 | 409, state unchanged                                          |
| EC-BKG-09 ★ | Event already started / in the past                      | 409, state unchanged                                          |
| EC-BKG-10   | Event starts exactly now (boundary)                      | 409                                                           |
| EC-BKG-11   | Event not found / deleted                                | 404                                                           |
| EC-BKG-12   | Unauthenticated                                          | 401                                                           |
| EC-BKG-13   | Admin books                                              | 403 `FORBIDDEN`, nothing changes (AMB-18 revised 2026-12-11)  |
| EC-BKG-14   | Same user books same event twice                         | Two separate bookings (AMB-19)                                |
| EC-BKG-15 ★ | Concurrent: 2 users each request the last 1 seat         | Exactly one 201, one 409; seats = 0                           |
| EC-BKG-16 ★ | Concurrent: 20 requests × 1 ticket on a 10-seat event    | Exactly 10 succeed; seats = 0; never negative                 |
| EC-BKG-17   | Concurrent booking + admin add-seats                     | Final seats = initial − booked + added                        |
| EC-BKG-18   | Price changes concurrently with booking                  | Booking uses one consistent price read within its transaction |
| EC-BKG-19   | DB failure after seat decrement, before booking insert   | Transaction rolled back; seats unchanged; 500                 |
| EC-BKG-20   | Very large tickets value (e.g. 1e12, > int32)            | 400 or 409; never overflow / 500                              |
| EC-BKG-21   | Total price with decimal price (e.g. 19.99 × 3)          | 59.97 exactly                                                 |

## 6. Add seats — `POST /api/events/:id/add-seats`

| ID           | Scenario                                      | Expected                        |
| ------------ | --------------------------------------------- | ------------------------------- |
| EC-SEAT-01 ★ | Admin adds 50                                 | 200; seats +50                  |
| EC-SEAT-02   | seats = 0, negative, decimal, string, missing | 400, state unchanged            |
| EC-SEAT-03 ★ | Regular user                                  | 403                             |
| EC-SEAT-04   | Event not found                               | 404                             |
| EC-SEAT-05   | Event already started                         | Per AMB-14                      |
| EC-SEAT-06   | Very large value causing integer overflow     | 400 (upper bound validated)     |
| EC-SEAT-07   | Two concurrent add-seats                      | Both applied (atomic increment) |

## 7. My bookings — `GET /api/bookings/me`

| ID         | Scenario                        | Expected                              |
| ---------- | ------------------------------- | ------------------------------------- |
| EC-ME-01 ★ | User with bookings              | Only own bookings, with event summary |
| EC-ME-02 ★ | Another user's bookings exist   | Not included                          |
| EC-ME-03   | Includes cancelled bookings     | Yes, with status `cancelled`          |
| EC-ME-04   | No bookings                     | 200 `[]`                              |
| EC-ME-05   | Booking for a past event        | Included; not cancellable             |
| EC-ME-06   | Unauthenticated                 | 401                                   |
| EC-ME-07 ★ | Booking of a soft-deleted event | Still listed, flagged as removed      |

## 8. Cancel — `POST /api/bookings/:id/cancel`

| ID          | Scenario                                           | Expected                                  |
| ----------- | -------------------------------------------------- | ----------------------------------------- |
| EC-CAN-01 ★ | Owner cancels before event start                   | 200; status `cancelled`; seats += tickets |
| EC-CAN-02 ★ | Another user cancels                               | 403, state unchanged                      |
| EC-CAN-03 ★ | Admin (not owner) cancels                          | 403, state unchanged                      |
| EC-CAN-04 ★ | Already cancelled                                  | 409; seats not restored again             |
| EC-CAN-05 ★ | Event already started                              | 409, state unchanged                      |
| EC-CAN-06   | Event starts exactly now                           | 409                                       |
| EC-CAN-07   | Booking not found / malformed ID                   | 404 / 400                                 |
| EC-CAN-08 ★ | Two concurrent cancels of same booking             | One 200, one 409; seats restored once     |
| EC-CAN-09   | Cancel concurrent with a new booking on same event | Final seats consistent                    |
| EC-CAN-10   | DB failure between status update and seat restore  | Rolled back; booking still confirmed      |
| EC-CAN-11   | Unauthenticated                                    | 401                                       |

## 9. Frontend

| ID         | Scenario                                                        | Expected                                                            |
| ---------- | --------------------------------------------------------------- | ------------------------------------------------------------------- |
| EC-FE-01 ★ | Event sold out                                                  | Book button disabled, "Sold out" label                              |
| EC-FE-02 ★ | Event started while page was open                               | Book disabled (time-based); server still rejects if clicked earlier |
| EC-FE-03   | Quantity input outside 1…seats                                  | Prevented in UI; server error shown if bypassed                     |
| EC-FE-04   | Server returns 409 (seats taken meanwhile)                      | Clear message, list refreshed                                       |
| EC-FE-05   | Token expired mid-session (401)                                 | Logout and redirect to login with message                           |
| EC-FE-06   | Regular user opens admin URL directly                           | Redirect / "not authorised"; API also returns 403                   |
| EC-FE-07 ★ | Cancel button only for confirmed bookings of events not started | Hidden/disabled otherwise                                           |
| EC-FE-08   | Double-click on Book / Cancel                                   | Button disabled while request in flight                             |
| EC-FE-09   | Network failure / backend down                                  | Error state, retry option; no blank screen                          |
| EC-FE-10   | Empty states (no events, no search results, no bookings)        | Friendly message                                                    |
| EC-FE-11 ★ | Mobile width (375 px)                                           | Usable, no horizontal scroll                                        |
| EC-FE-12   | Event times                                                     | Shown in the user's local timezone                                  |
| EC-FE-13   | Delete event                                                    | Confirmation dialog before calling API                              |
| EC-FE-14   | Booking of a removed event in My Bookings                       | "Event removed" label shown                                         |
| EC-FE-15   | Not logged in, opens events page                                | Redirect to login (AMB-01)                                          |

## 11. Venues (ADR-019)

| ID        | Scenario                                                                 | Expected                                                               |
| --------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| EC-VEN-01 | Second event at the same venue, same India date, other time              | 409 `VENUE_UNAVAILABLE`, nothing stored                                |
| EC-VEN-02 | 23:59:59.999 IST vs 00:00 IST the next date                              | Same date → 409; next date → 201                                       |
| EC-VEN-03 | Same date and time at another venue                                      | 201                                                                    |
| EC-VEN-04 | The other event at the venue that date is deleted                        | 201 (deleted events do not occupy)                                     |
| EC-VEN-05 | Code taken **and** venue occupied                                        | 409 `EVENT_CODE_TAKEN` (the code index is checked first)               |
| EC-VEN-06 | 10 concurrent creates, same venue and date                               | Exactly one 201, nine 409 `VENUE_UNAVAILABLE`                          |
| EC-VEN-07 | Update: move to an occupied venue or date                                | 409, event unchanged                                                   |
| EC-VEN-08 | Update: same venue and date, or a new time on the same date              | 200 (never conflicts with itself)                                      |
| EC-VEN-09 | Two concurrent updates moving two events to the same venue and date      | One 200, one 409                                                       |
| EC-VEN-10 | `newVenue` equal to an existing venue ignoring case and spaces           | Reuses it; no new row                                                  |
| EC-VEN-11 | `newVenue` with a taken event code                                       | 409 `EVENT_CODE_TAKEN`; the new venue is not kept                      |
| EC-VEN-12 | 5 concurrent events adding the same new venue                            | All 201; one venue row                                                 |
| EC-VEN-13 | No venue; both `venueId` and `newVenue`; non-UUID; old free-text `venue` | 400 `VALIDATION_ERROR` (field `venueId`)                               |
| EC-VEN-14 | Unknown or inactive `venueId`; `newVenue` matching an inactive venue     | 400 (`venueId` / `newVenue`)                                           |
| EC-VEN-15 | UI: venue booked on the chosen date                                      | Greyed out, "Booked on this date", not selectable by mouse or keyboard |
| EC-VEN-16 | UI: date changed after choosing a venue that is booked on the new date   | Message at the venue; saving blocked                                   |
| EC-VEN-17 | UI: another admin took the venue meanwhile                               | Server 409 shown at the venue; the list is refreshed                   |

## 12. Waitlist (V2 Phase 11, ADR-024)

| ID       | Scenario                                                        | Expected                                                                |
| -------- | --------------------------------------------------------------- | ----------------------------------------------------------------------- |
| EC-WL-01 | Join a sold-out upcoming event (user or admin)                  | 201, `waiting`                                                          |
| EC-WL-02 | Join while seats are available                                  | 409 `SEATS_AVAILABLE`, nothing stored                                   |
| EC-WL-03 | Join a started event                                            | 409 `EVENT_STARTED`                                                     |
| EC-WL-04 | Join a removed, unknown or non-UUID event                       | 404 `EVENT_NOT_FOUND`                                                   |
| EC-WL-05 | Join twice; 10 parallel joins by one account                    | 409 `ALREADY_ON_WAITLIST`; exactly one entry                            |
| EC-WL-06 | More than `WAITLIST_MAX_ACTIVE_PER_USER` active entries         | 409 `WAITLIST_LIMIT_EXCEEDED`                                           |
| EC-WL-07 | Join without CSRF token / from another origin / without session | 403 `CSRF_REJECTED` / 403 / 401                                         |
| EC-WL-08 | Rejoin after leaving or expiry                                  | 201, new entry at the back                                              |
| EC-WL-09 | List own entries                                                | Only own, newest first; customer position counts waiting customers only |
| EC-WL-10 | Admin lists entries                                             | `position: null`, `notificationEligible: false`                         |
| EC-WL-11 | Leave own active entry                                          | 204                                                                     |
| EC-WL-12 | Leave again / leave a final entry                               | 409 `WAITLIST_ENTRY_NOT_ACTIVE`                                         |
| EC-WL-13 | Leave someone else's entry                                      | 403 `NOT_WAITLIST_OWNER`                                                |
| EC-WL-14 | Leave during an active window                                   | 204; next customer notified if seats remain                             |
| EC-WL-15 | 3 tickets released                                              | One customer notified                                                   |
| EC-WL-16 | Admins at the front of the queue                                | Skipped; first customer notified; admins stay `waiting`                 |
| EC-WL-17 | Only admins waiting                                             | Nobody notified; seats stay on sale                                     |
| EC-WL-18 | Window ends (exactly 30:00)                                     | `expired`; next customer notified if seats remain; seats unchanged      |
| EC-WL-19 | Window would pass the start time                                | Window ends at the start                                                |
| EC-WL-20 | Notified customer loses the seats to another buyer              | 409 `INSUFFICIENT_SEATS`; entry stays `notified` until the window ends  |
| EC-WL-21 | Event removed or started with active entries                    | Entries `closed`; nobody notified; queued email skipped                 |
| EC-WL-22 | Parallel cancellations / add-seats / worker ticks               | At most one `notified` entry per event                                  |
| EC-WL-23 | Booking and expiry race for the same entry                      | Exactly one of `booked` / `expired`                                     |
| EC-WL-24 | Admin on a waitlist tries to book                               | 403 `FORBIDDEN` (unchanged), seats unchanged                            |

## 13. Notification delivery (V2 Phase 11, ADR-023)

| ID        | Scenario                                                                                          | Expected                                                                 |
| --------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| EC-NTF-01 | Notifying transaction rolls back                                                                  | No outbox row                                                            |
| EC-NTF-02 | Provider accepts                                                                                  | `sent`, `sent_at`, provider id, one attempt row                          |
| EC-NTF-03 | Network error, timeout, 408, 429, 5xx                                                             | Back to `pending` with backoff; attempt recorded                         |
| EC-NTF-04 | 400/401/403/404/422                                                                               | `failed` at once                                                         |
| EC-NTF-05 | Attempt limit reached                                                                             | `failed`                                                                 |
| EC-NTF-06 | Worker crashes while `sending`                                                                    | Reclaimed after the lease; provider idempotency key prevents a duplicate |
| EC-NTF-07 | Window ended / owner no longer a customer / event removed or started / no seats left at send time | `skipped` with a reason, nothing sent                                    |
| EC-NTF-08 | Provider down during bookings                                                                     | Bookings, cancellations and add-seats succeed                            |
| EC-NTF-09 | Two workers                                                                                       | Each row sent once                                                       |
| EC-NTF-10 | Logs                                                                                              | Row id, kind, attempt, error code only: no address, content or key       |

## 14. Admin analytics (V2 Phase 13, ADR-026)

| ID       | Case                                                                       | Expected                                                                               |
| -------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| EC-AN-01 | No session / customer / admin                                              | 401 / 403 / 200 on every analytics endpoint                                            |
| EC-AN-02 | No dates                                                                   | Last 30 India days including today                                                     |
| EC-AN-03 | Booking at 23:59:59 IST on `to`                                            | Included                                                                               |
| EC-AN-04 | Booking at 00:00:00 IST the day after `to` (18:30 UTC)                     | Excluded                                                                               |
| EC-AN-05 | Booking at 00:00 IST on `from` (18:30 UTC the day before)                  | Included                                                                               |
| EC-AN-06 | `from` after `to`; `2026-02-30`; `12/01/2026`; range longer than the limit | 400 `VALIDATION_ERROR` naming the field                                                |
| EC-AN-07 | `eventId` / `venueId` malformed                                            | 400; well-formed but unknown → 200, empty                                              |
| EC-AN-08 | A booking made in the range and cancelled after it                         | Counted in bookings made (gross) and in the cohort's cancelled part; net excludes it   |
| EC-AN-09 | A booking made before the range, cancelled in it                           | Only in cancellations made; not subtracted from this range's net value                 |
| EC-AN-10 | Removed event with bookings in the range                                   | Included, `removed: true`                                                              |
| EC-AN-11 | Add-seats after bookings                                                   | Capacity grows, occupancy falls                                                        |
| EC-AN-12 | Capacity 0 (no seats, no confirmed tickets)                                | `occupancy: null`                                                                      |
| EC-AN-13 | Weekly trend over a range starting mid-week                                | First bucket starts at `from`, buckets after it start on Mondays; empty weeks are zero |
| EC-AN-14 | Admin waitlist entries                                                     | Counted only in `admins.joined`, never in customer demand or conversion                |
| EC-AN-15 | No notifications sent                                                      | `conversionRate: null`                                                                 |
| EC-AN-16 | Any analytics request                                                      | No row in bookings, events, waitlist or outbox changes                                 |

## 15. Partial cancellation and live waitlist (Phase 14; ADR-027, ADR-028)

| ID       | Scenario                                                                      | Expected                                                                                               |
| -------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| EC-PC-01 | Cancel 2 of 5                                                                 | 200; confirmed, `confirmedTickets` 3, seats +2, one history row                                        |
| EC-PC-02 | Then cancel the remaining 3                                                   | 200; `cancelled`, `cancelled_at` set, seats +3, two history rows                                       |
| EC-PC-03 | No body / `{}`                                                                | Cancels all remaining (old behaviour)                                                                  |
| EC-PC-04 | `tickets` 0, −1, 1.5, "2", above `MAX_TICKETS_PER_BOOKING`                    | 400 `VALIDATION_ERROR`, nothing changes                                                                |
| EC-PC-05 | `tickets` greater than still confirmed                                        | 409 `TOO_MANY_TICKETS`, nothing changes                                                                |
| EC-PC-06 | Partial cancel on someone else's booking / started event / cancelled one      | 403 `NOT_BOOKING_OWNER` / 409 `EVENT_STARTED` / 409 `BOOKING_ALREADY_CANCELLED`                        |
| EC-PC-07 | Two parallel cancels of 3 on a booking of 5                                   | One 200, one 409 `TOO_MANY_TICKETS`; cancelled 3, seats +3                                             |
| EC-PC-08 | Partial cancel on a sold-out event with a waitlist                            | The earliest waiting customer is notified                                                              |
| EC-PC-09 | Partial cancel of a removed event's booking before start                      | Allowed (ADR-006)                                                                                      |
| EC-PC-10 | Direct SQL setting `cancelled_tickets` above `tickets`, or status out of step | Rejected by CHECK                                                                                      |
| EC-PC-11 | Analytics with a partially cancelled booking                                  | Tickets/value split by ticket; booking counted as still confirmed; cancellation counted on its own day |
| EC-LW-01 | Stream opens                                                                  | `waitlist` frame with own entries (empty list if none)                                                 |
| EC-LW-02 | Own entry notified / expired / booked / left                                  | New `waitlist` frame with the new status                                                               |
| EC-LW-03 | Someone ahead on the same event leaves                                        | New frame with the improved position                                                                   |
| EC-LW-04 | Change on an event the account has no entry for                               | No frame                                                                                               |
| EC-LW-05 | Frame content                                                                 | Only the owner's entries                                                                               |
| EC-LW-06 | Customer's entry becomes `notified` while on any page                         | Alert with event, head-start end, Book link; dismiss hides it for the tab session                      |
| EC-LW-07 | Admin account                                                                 | Live My Waitlist, never an alert                                                                       |

## 10. Cross-cutting

| ID      | Scenario                                                 | Expected                                                                                                                                             |
| ------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| EC-X-01 | Unknown route                                            | 404 JSON                                                                                                                                             |
| EC-X-02 | Unexpected exception in production                       | 500 generic body, no stack trace, logged server-side                                                                                                 |
| EC-X-03 | Prisma unique-violation reaching the HTTP layer          | Mapped to 409, not 500                                                                                                                               |
| EC-X-04 | Oversized request body                                   | 413                                                                                                                                                  |
| EC-X-05 | Missing required env var (DB URL, JWT secret) at startup | App refuses to start with a clear message                                                                                                            |
| EC-X-06 | Request from another origin                              | No CORS headers are sent (same-origin deployment), so browsers block cross-origin reads; state-changing requests from another origin → 403 (ADR-014) |
