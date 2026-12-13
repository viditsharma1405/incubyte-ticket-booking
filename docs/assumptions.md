# Ambiguities and Assumptions

Each item lists the issue, possible interpretations, the recommended default, and whether a decision from you is **essential** before the affected phase.

**Review status:** Reviewed and approved by the developer on 2026-12-10. The five essential items were decided as recorded below (**DECIDED**). All other items use their documented default (**DEFAULT ACCEPTED**).

"Essential" means that choosing wrongly would change the specification, the API contract, or the data model in a way that is expensive to undo. Everything else is applied as stated unless you object.

---

## Summary

| ID     | Topic                                    | Default / decision                                                                                          | Essential? | Affects           |
| ------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------- | ----------------- |
| AMB-01 | Are event listing and search public?     | **DECIDED:** token required for all event endpoints                                                         | Decided    | Auth, frontend    |
| AMB-02 | How are admins created?                  | **DECIDED:** seed script from env vars; registration always creates USER                                    | Decided    | Auth, setup       |
| AMB-03 | Meaning of "upcoming"                    | `startsAt > now`                                                                                            | No         | Events            |
| AMB-04 | Does search include past events?         | No, upcoming only                                                                                           | No         | Events            |
| AMB-05 | Event code case sensitivity              | Case-insensitive, stored uppercase                                                                          | No         | Events            |
| AMB-06 | Category: fixed list or free text        | Fixed: concert, conference, sports, theatre                                                                 | No         | Events, DB        |
| AMB-07 | Deleting an event that has bookings      | **DECIDED:** soft delete; booking history kept and shown as removed                                         | Decided    | Events, DB        |
| AMB-08 | Price type and free events               | Decimal(10,2), ≥ 0                                                                                          | No         | Events, DB        |
| AMB-09 | Creating/updating events in the past     | Rejected                                                                                                    | No         | Events            |
| AMB-10 | Timezones                                | Store UTC; API takes ISO 8601 with offset                                                                   | No         | All               |
| AMB-11 | `"2"` vs `2` for tickets                 | Only JSON integers accepted                                                                                 | No         | Bookings          |
| AMB-12 | Can PUT change seats available?          | No; use add-seats                                                                                           | No         | Events, inventory |
| AMB-13 | Cancel by non-owner: 403 or 404?         | 403                                                                                                         | No         | Bookings          |
| AMB-14 | Add-seats limits and past events         | Integer 1…100 000; rejected for started events                                                              | No         | Inventory         |
| AMB-15 | Registration fields                      | name, email, password                                                                                       | No         | Auth              |
| AMB-16 | Error status codes and shape             | 400/401/403/404/409/429/500, uniform JSON                                                                   | No         | All               |
| AMB-17 | AI co-author trailer identity            | **DECIDED:** `Co-authored-by: Claude Code <AI@users.noreply.github.com>`                                    | Decided    | Git               |
| AMB-18 | Can admins book tickets?                 | No (revised 2026-12-11; was Yes)                                                                            | No         | Bookings          |
| AMB-19 | Multiple bookings for the same event     | Allowed                                                                                                     | No         | Bookings          |
| AMB-20 | Pagination                               | Not implemented                                                                                             | No         | Events            |
| AMB-21 | PUT: full replace or partial             | Partial (any subset of fields)                                                                              | No         | Events            |
| AMB-22 | Phase prompt files inside `prompts/`     | **DECIDED:** `prompts/phase-prompts/` + `prompts/sessions/` (applied)                                       | Decided    | Submission        |
| AMB-23 | Time zone of a venue's calendar date     | **DECIDED:** India (Asia/Kolkata)                                                                           | Decided    | Venues            |
| AMB-24 | Event API shape for venues               | **DECIDED:** `venueId` or `newVenue` in; `venue` + `venueId` + `city` out                                   | Decided    | Venues, API       |
| AMB-25 | Duplicate venues                         | Same name + city ignoring case and repeated spaces                                                          | No         | Venues            |
| AMB-26 | Existing free-text venues                | Become added venues with city "Unspecified"                                                                 | No         | Venues            |
| AMB-27 | Who chooses the event code               | **DECIDED:** the server (`EVT-000123`); API still accepts a code                                            | Decided    | Events, API       |
| AMB-28 | When can someone join a waitlist?        | **DECIDED:** only when the event is sold out and has not started                                            | Decided    | Waitlist          |
| AMB-29 | How many people are notified at once     | **DECIDED:** one customer per event at a time                                                               | Decided    | Waitlist          |
| AMB-30 | Expired / left / closed entries          | **DECIDED:** final; rejoining creates a new entry at the back                                               | Decided    | Waitlist          |
| AMB-31 | Waitlisted user books                    | Any confirmed booking by them marks the active entry `booked`                                               | No         | Waitlist          |
| AMB-32 | Reminder granularity                     | Per user per event (Phase 12)                                                                               | No         | Notifications     |
| AMB-33 | Window near the event start              | **DECIDED:** 30 minutes or until the start, whichever comes first                                           | Decided    | Waitlist          |
| AMB-34 | Change notices for pre-V2 bookings       | **DECIDED:** yes, to every confirmed booking at fan-out time (Phase 12)                                     | Decided    | Notifications     |
| AMB-35 | Analytics dates                          | **DECIDED:** India time, `from`/`to` inclusive (Phase 13)                                                   | Decided    | Analytics         |
| AMB-36 | Admins on waitlists                      | **DECIDED:** API may join/view/leave; never notified; no position. UI: no waitlist for admins (2026-12-13)  | Decided    | Waitlist          |
| AMB-37 | Availability email when sold out again   | Skipped if no seats are left at send time (`no_seats`)                                                      | No         | Waitlist          |
| AMB-38 | Which events the performance table lists | Matching the filters, with a booking made in the range or starting in it                                    | No         | Analytics         |
| AMB-39 | Cancellation rate                        | By booking count, within the bookings-made cohort                                                           | No         | Analytics         |
| AMB-40 | Waitlist analytics cohorts               | Joined by `joined_at`; notifications by `notified_at`; "sent" = outbox status `sent`; waiting is a snapshot | No         | Analytics         |
| AMB-41 | Trend buckets                            | Monday weeks, calendar months, India time; first/last bucket clipped to the range                           | No         | Analytics         |
| AMB-42 | Rates                                    | Numbers with 1 decimal; `null` when the denominator is 0                                                    | No         | Analytics         |
| AMB-43 | Unknown filter ids                       | 200 with empty results (malformed ids → 400)                                                                | No         | Analytics         |
| AMB-44 | Partial ranges and the limit             | Only `from` → to today; only `to` → 30 days back; at most `ANALYTICS_MAX_RANGE_DAYS` (366)                  | No         | Analytics         |
| AMB-45 | "Currently confirmed tickets" card       | The bookings-made cohort's tickets still confirmed now                                                      | No         | Analytics         |
| AMB-46 | Cancel with no ticket count              | Cancels every remaining ticket (old behaviour)                                                              | No         | Bookings          |
| AMB-47 | "Cancelled" bookings in analytics        | Fully cancelled only; tickets and value split exactly                                                       | No         | Analytics         |
| AMB-48 | Dismissing the "your turn" alert         | Hidden for that window until the tab closes                                                                 | No         | Waitlist          |

---

## Details

### AMB-01 Are event listing and search public? — **Essential**

**Issue.** The assignment puts all event endpoints under the heading "Events (Protected)", including `GET /api/events` and `GET /api/events/search`. Many booking sites let visitors browse without logging in.
**Interpretations.** (a) All event endpoints need a token. (b) Reads are public, writes need a token.
**Default.** (a). It is the literal text, and an assessor checking "protected" endpoints would test it. The frontend then shows the events page only after login, with the login page as the landing page.
**Trade-off.** (b) gives a nicer first impression but deviates from the specification.

**DECISION (approved).** All event endpoints, including `GET /api/events` and `GET /api/events/search`, require a valid token, because the PDF lists them under "Events (Protected)". Unauthenticated visitors see the login/register pages only.

### AMB-02 How are admins created? — **Essential**

**Issue.** The assignment requires admin-only endpoints but does not say how an admin comes to exist. `CLAUDE.md` forbids creating admins through public registration.
**Interpretations.** (a) Seed script that creates an admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD` env vars. (b) A CLI command to promote an existing user. (c) An admin-only "create admin" endpoint (needs a first admin anyway).
**Default.** (a), idempotent, documented in the README with demo credentials for local use only. The role is stored on the user and included in the login response.

**DECISION (approved).** An idempotent admin seed script reads `ADMIN_EMAIL`, `ADMIN_PASSWORD` (and optional `ADMIN_NAME`) from environment variables, hashes the password, and creates or promotes that account to ADMIN. Credentials are never hardcoded or committed; `.env.example` holds placeholders only. Public registration always creates role USER and never accepts a role from the client.

### AMB-03 Meaning of "upcoming"

**Default.** `startsAt > now` (server time, UTC). An event that has started is no longer upcoming, matching "has already started" in the frontend rule. Sold-out upcoming events are still listed.

### AMB-04 Does search include past events?

**Issue.** Search supports a date range, which could point to the past.
**Default.** Search returns only upcoming events, consistent with the dashboard and with "book" being the purpose. A past-only date range returns an empty list. Admins have no separate "all events" view (not required).

### AMB-05 Event code case sensitivity and format

**Default.** Trim, uppercase, unique on the normalised value; 2–30 characters of `A–Z`, `0–9`, `-`. So `rock-1` and `ROCK-1` are duplicates. The code can be changed via update (the assignment implies this by mentioning updates with a duplicate code).

### AMB-06 Category: fixed list or free text

**Issue.** "category (e.g., concert, conference, sports, theatre)" — "e.g." could mean examples of an open set.
**Default.** Fixed enum of the four named values. It makes filtering reliable and keeps the dropdown simple; adding a value later is a small migration. Not adding an "other" value, to avoid inventing one.

### AMB-07 Deleting an event that has bookings — **Essential**

**Issue.** The assignment requires `DELETE /api/events/:id` and also requires every booking to be stored with its event. A hard delete either fails on the foreign key or destroys booking history.
**Interpretations.**

- (a) **Soft delete**: set `deletedAt`; the event disappears from listings, search, booking and admin edits; existing bookings remain visible in My Bookings marked as "event removed".
- (b) **Restrict**: refuse to delete (409) when any booking exists; hard delete otherwise.
- (c) **Cascade**: delete the event and its bookings.
  **Default.** (a). It satisfies "delete" from the user's view, keeps the booking record the assignment requires, and never fails unexpectedly for the admin. Cost: every event query must filter `deletedAt IS NULL` (handled once in the repository).
  **Open sub-question.** Should confirmed bookings of a deleted upcoming event be cancelled automatically (tickets no longer usable)? Default: leave them as they are and show "event removed"; there is no payment to refund. Tell me if you prefer automatic cancellation.
  (c) is not recommended: it silently loses data.

**DECISION (approved).** Events are soft-deleted (`deletedAt` set). Deleted events are excluded from listing, search, booking, add-seats, update and second delete (all return 404). Booking history is preserved: My Bookings still shows bookings of a removed event, labelled "Event removed", with its stored name/date/price data. The soft delete is applied uniformly to every deleted event (with or without bookings), which keeps one code path and never loses history. Existing confirmed bookings are not auto-cancelled (no payments exist); whether the Cancel button stays available for them is settled in Phase 2.

### AMB-08 Price type and free events

**Default.** `DECIMAL(10,2)`, value ≥ 0, at most 2 decimals. Free events (0) allowed. Currency is not specified; prices are a plain amount and the frontend shows one currency symbol from configuration (choose it in Phase 7).

### AMB-09 Creating/updating events in the past

**Default.** Rejected (400). The assignment only forbids booking past events, but creating one has no use and would never be listed. Updating other fields of an event that already started is also rejected (409) to keep history stable.

### AMB-10 Timezones

**Default.** Stored as `timestamptz` (UTC). API requires ISO 8601 strings with an offset (`2027-03-01T19:30:00+05:30` or `Z`). Frontend shows local time and sends ISO with offset.

### AMB-11 `"2"` vs `2` for tickets

**Default.** Only JSON integers. `"2"` → 400. The assignment's example uses a number; strict typing avoids surprises like `"2abc"`.

### AMB-12 Can PUT change seats available?

**Issue.** Seats available is an event attribute, but the assignment provides a dedicated add-seats endpoint, and bookings change seats continuously.
**Default.** PUT does not accept `seatsAvailable`; seats change only through booking, cancellation and add-seats. Avoids an admin overwriting seats and silently undoing concurrent bookings. Reducing seats is therefore not possible (not required).

### AMB-13 Cancel by a non-owner: 403 or 404?

**Default.** 403 `You can only cancel your own bookings.` Clear and matches the wording. (404 would hide that the booking exists; acceptable but less clear for the assessment.)

### AMB-14 Add-seats limits and past events

_Phase 2 update:_ the numeric limit is superseded by ADR-015 (configurable `MAX_SEATS_PER_EVENT` applied to total capacity); the started-event rule below is unchanged.
**Default.** Integer from 1 to 100 000 per call (prevents overflow). Rejected with 409 for started events, because the seats could never be sold. Allowed for sold-out events (that is the main use).

### AMB-15 Registration fields

**Default.** `name` (1–100 chars), `email` (valid, unique, case-insensitive), `password` (8–72 characters). Registration returns the created user (201) but does not log in automatically; the frontend logs in right after for convenience.

### AMB-16 Error status codes and shape

**Default.**

- `400` malformed or invalid input (schema)
- `401` missing/invalid/expired token, bad credentials
- `403` authenticated but not allowed (role, ownership)
- `404` resource not found
- `409` conflicts with current state: duplicate code/email, not enough seats, event started, already cancelled
- `429` rate limited; `500` unexpected

Body: `{ "error": { "code": "INSUFFICIENT_SEATS", "message": "Only 3 seats left.", "details": [...] } }`.
Some teams use 422 for business-rule failures; 409 is chosen for consistency. Confirmed in Phase 2 (ADR-009); the final code list is in `api-design.md` §1.2.

### AMB-17 AI co-author trailer identity — **Essential (before the first commit)**

**Issue.** The assignment shows `Co-authored-by: AI Tool Name <AI@users.noreply.github.com>` and `CLAUDE.md` asks for "the actual AI tool identity accepted by the assessment". The identity must be honest and consistent.
**Options.** (a) `Co-authored-by: Claude <noreply@anthropic.com>` (Anthropic's standard Claude Code trailer). (b) Follow the example's domain literally, e.g. `Co-authored-by: Claude <claude@users.noreply.github.com>`.
**Default.** (a), because it is Claude Code's real identity. Both follow the "two empty lines before the trailer" format. Please confirm.

**DECISION (approved).** Every AI-assisted commit ends with two empty lines followed by exactly:

```
Co-authored-by: Claude Code <AI@users.noreply.github.com>
```

The trailer is added only to commits where Claude Code actually contributed. If another AI tool (e.g. ChatGPT) contributed to a commit, its own truthful trailer is added as well. AI co-authorship is never fabricated.

### AMB-18 Can admins book tickets?

**Original default (Phase 1).** Yes. The assignment restricts certain actions to admins but never forbids admins from booking. They can cancel only their own bookings.

**Revised by the developer, 2026-12-11 (after Phase 7): No.** Admin accounts operate the catalogue; customers book from their own accounts. `POST /api/events/:id/book` requires role `user` (403 `FORBIDDEN` for admins, checked before validation); the UI hides Book buttons and My Bookings from admins. `GET /api/bookings/me` and cancellation are unchanged, so any booking an admin made before the change stays visible to and cancellable by its owner through the API.

### AMB-19 Multiple bookings for the same event

**Default.** Allowed; each is a separate booking record. No per-user maximum (none is specified).

### AMB-20 Pagination

**Default.** Not implemented (YAGNI); a sensible result limit can be added later. The assignment says "a list of all upcoming events".
**Confirmed (2026-12-11, Phase 5).** The Phase 5 prompt asked for pagination and sorting; the developer chose to keep this approved decision. List and search return every match, ordered by start time, then name, then id.

### AMB-21 PUT: full replace or partial

**Default.** Accept any non-empty subset of editable fields (code, name, venue, category, startsAt, ticketPrice) and validate each provided field. Slightly less REST-pure than full replacement, but simpler for the admin form and for manual testing.

### AMB-22 Phase prompt files inside `prompts/` — **Essential (before submission)**

**Issue.** The assignment says `prompts/` must hold the AI chat history "exactly as your tool exports or saves it", for every session. `prompts/` currently holds hand-written phase prompts (`phase-01…09.md`). These are inputs, not chat exports. Assessors might read them as edited or summarised history.
**Default.** Keep the phase prompts but move them to `prompts/phase-prompts/`, and store each session's raw export (for example Claude Code's `.jsonl` transcript or `/export` output) in `prompts/sessions/` without editing. Redact only credentials, personal data (including your email address) and local paths. The README explains the layout. No files will be moved without your approval.

**DECISION (approved, applied 2026-12-10).**

- `prompts/phase-prompts/` — hand-written phase instructions (moved there from `prompts/`).
- `prompts/sessions/` — complete, original, unedited exports of **every** AI session used for this assessment, from **both Claude Code and ChatGPT**. Only credentials, personal information (including email addresses) and local file paths may be redacted.

Preservation plan:

- Claude Code: each session's raw `.jsonl` transcript is saved by Claude Code under `~/.claude/projects/<encoded-working-dir>/<session-id>.jsonl`. The current session's transcript is `~/.claude/projects/<encoded-home-dir>/33a0636d-ce1d-4ab1-b790-5f070fc27382.jsonl` (the session started in the home folder). Copy each file unchanged into `prompts/sessions/` once its session ends (copying mid-session captures an incomplete log), and optionally also save `/export` output.
- ChatGPT: only the developer can export these (ChatGPT data export or public share links). Save each conversation unchanged into `prompts/sessions/`, named with the tool, e.g. `chatgpt-<topic>.json` or a `.txt`/`.md` file containing the share link.
- A checklist of every session is verified in Phase 9 before submission.

---

### AMB-23 Which time zone decides a venue's "calendar date"? — **Decided 2026-12-11**

Start times are instants (UTC). The developer chose **India (Asia/Kolkata, UTC+05:30, no daylight saving)**, matching the Indian venue list and INR prices, so the rule does not depend on an admin's browser. Alternative considered: UTC (an evening event in India could fall on the "wrong" date).

### AMB-24 How does the event API refer to venues? — **Decided 2026-12-11**

Create/update take `venueId`, or `newVenue: { name, city }` for "Other" (saved in the same transaction as the event). Responses keep `venue` (the name) and add `venueId` and `city`, so readers of the old shape keep working. The free-text `venue` request field is no longer accepted (400 asks for `venueId`). The venue search filter still matches the venue name.

### AMB-25 When are two venues duplicates?

**Default.** When name and city are equal after trimming, collapsing inner whitespace and ignoring case. Punctuation and spelling variants ("M.A. Chidambaram" vs "MA Chidambaram") are different venues; catching those would need fuzzy matching, which is out of scope.

### AMB-26 What happens to existing events' free-text venues?

**Default.** The migration turns each distinct venue text (normalised, case-insensitive) into an added venue with city "Unspecified"; an admin can move the event to a listed venue. If two active events would share a venue on the same date, the migration stops before changing anything and asks for one to be moved or deleted.

**Note on AMB-18.** The venue brief (2026-12-11) listed "admins can book" among approved decisions; this conflicted with the committed revision of AMB-18. The developer confirmed: **admins still cannot book**.

### AMB-27 Who chooses the event code? — **Decided 2026-12-11**

The developer asked that admins no longer type codes. Decided: the form has no code field; the server issues `EVT-` + a number of at least six digits from a database sequence (gaps allowed). The API still accepts a client code, so the assessment's rule "adding or updating with an existing code is rejected" stays in force and tested; `EVT-<digits>` is reserved so client and generated codes can never collide. The edit form shows the code read-only (codes stay stable once issued). Alternatives considered: rejecting client codes altogether (the duplicate-code rule would then only apply to updates); category + date codes (long, and misleading after an edit); random codes (need collision retries).

### AMB-28 When can someone join a waitlist? — **Decided 2026-12-13 (Phase 10)**

Only when the event exists, is not removed, has not started and has `seats_available = 0`. Otherwise 409 `SEATS_AVAILABLE` ("This event isn't sold out, so there's no waitlist right now."; the same wording for both roles, so it never tells an admin to book) or the usual 404 / `EVENT_STARTED`.

### AMB-29 How many people are notified at once? — **Decided 2026-12-13**

One customer per event at a time, even if several tickets are released. The next customer is notified when that window ends: they book, they leave, or the window expires. A notification is **not** a reservation: nothing is held, and anyone may book the seats meanwhile.

### AMB-30 What happens to expired, left and closed entries? — **Decided 2026-12-13 (D3)**

They are final. A user who wants to try again joins again and gets a new entry at the back of the queue.

### AMB-31 A waitlisted user books

**Default.** Any confirmed booking by the user for that event marks their active entry (`waiting` or `notified`) as `booked`, whatever the ticket count. If the entry was `notified`, the next customer can then be notified.

### AMB-32 Reminder granularity (Phase 12)

**Default.** One 24-hour and one 1-hour reminder per user per event, however many bookings they hold for it (AMB-19).

### AMB-33 The notification window near the event start — **Decided 2026-12-13**

The window lasts 30 minutes (`WAITLIST_NOTIFICATION_MINUTES`) from the stored notification time, or until the event starts, whichever comes first.

### AMB-34 Change notices for bookings made before V2 (Phase 12) — **Decided 2026-12-13 (D2)**

Yes: a venue or date/time change is a new admin action, so every user with a confirmed booking at fan-out time is told, including bookings made before V2. This is separate from the reminder cutoff (ADR-025).

### AMB-35 Analytics dates (Phase 13) — **Decided 2026-12-13**

India time (Asia/Kolkata), `from` and `to` inclusive.

### AMB-36 Admins on waitlists — **Decided 2026-12-13**

Admins may join, view and leave waitlists, but they cannot book (AMB-18 unchanged), so their entries are never notified and are skipped when choosing the next customer: any number of admin entries at the front never delays a customer. Admin entries have no queue position (`position: null`, `notificationEligible: false`), and customers' positions do not count them. The UI says: "Admin accounts can't book tickets, so you won't get a ticket notification for this event."

**UI revised 2026-12-13 (developer request: "remove the complete my waitlist option from admin panel").** The admin UI offers no waitlist at all: no My Waitlist link, no join button or waitlist status on sold-out cards and event pages, and `/waitlist` redirects an admin to `/admin` (`RequireCustomer`). The API is unchanged: an admin's request to join still succeeds and is handled as above (never notified, no position), and the analytics keep admin entries separate. Existing admin entries stay in the database but are not shown.

### AMB-37 Availability email when the event sells out again before it is sent

**Default.** The worker re-checks just before sending. If the entry is no longer notified, the window has ended, the owner is no longer a customer, the event is removed or started, **or no seats are left**, the email is skipped with a reason instead of telling the customer seats are available. The window itself is unchanged (it is never extended); when it ends the next customer is notified only if seats are available again.

### AMB-38 Events in the performance table (Phase 13)

**Default.** An event is listed when it matches the event and venue filters and either had at least one booking made in the range or starts within the range (India dates). So an event on sale with no bookings yet still shows (with zeros), and an old event with no activity in the range does not. Removed events follow the same rule and are marked `removed`.

### AMB-39 Cancellation rate (Phase 13)

**Default.** Bookings of the bookings-made cohort that have since been cancelled, divided by the bookings in that cohort, × 100. By bookings, not tickets (ticket figures are shown next to it).

### AMB-40 Waitlist analytics cohorts (Phase 13)

**Default.** Role is the account's current role. Entries joined: `joined_at` in the range. Notifications: customer entries with `notified_at` in the range whose availability email has status `sent` (with the log provider this means "recorded as sent"). Booked after notification: those that ended `booked`. Windows expired: customer entries notified in the range that are `expired`. Currently waiting: a snapshot, not date-filtered. Conversion = booked after notification ÷ notifications sent, so it can never exceed 100 %.

### AMB-41 Trend buckets (Phase 13)

**Default.** Buckets start on the India calendar day, on Monday (ISO week) or on the 1st of the month. A bucket that starts before `from` or ends after `to` is clipped: only activity inside the range is counted, and its `start`/`end` show the clipped dates.

### AMB-42 Rates (Phase 13)

**Default.** Percentages are numbers rounded half-up to 1 decimal (`25.0`); `null` when the denominator is 0 (no bookings, no capacity, no notifications sent), shown as "—" in the UI.

### AMB-43 Unknown filter ids (Phase 13)

**Default.** A well-formed but unknown `eventId` or `venueId` returns 200 with zeros and empty lists (filters narrow results; they are not lookups). A malformed id is 400 `VALIDATION_ERROR`.

### AMB-44 Partial ranges and the limit (Phase 13)

**Default.** Both dates missing: the last 30 India days including today. Only `from`: up to today. Only `to`: the 30 days ending then. Future dates are allowed. Longer than `ANALYTICS_MAX_RANGE_DAYS` (default 366) days → 400.

### AMB-45 "Currently confirmed tickets" on the overview (Phase 13)

**Default.** The overview card shows `bookingsMade.stillConfirmed.tickets`: of the tickets booked in the range, those still confirmed now. It is not every confirmed ticket in the system (that figure has no time basis); per-event current confirmed tickets are in the event table.

### AMB-46 Cancel with no ticket count (Phase 14)

**Default.** No body, `{}` or no `tickets` field cancels every still-confirmed ticket, so existing clients behave exactly as before.

### AMB-47 Which bookings count as "cancelled" in analytics (Phase 14)

**Default.** `cancelled.bookings` and the event table's "cancelled" count are fully cancelled bookings; a partly cancelled booking counts as still confirmed. Tickets and value are split exactly by ticket, so partial cancellations are never lost. The cancellation rate stays fully cancelled bookings ÷ bookings (ADR-026).

### AMB-48 Dismissing the "your turn" alert (Phase 14)

**Default.** Dismissing hides the alert for that entry until the tab is closed (session storage). A later window for the same entry is a new notification and shows again.

## Explicitly out of scope (not in the assignment)

Payments, seat maps, email notifications, refresh tokens, password reset, WebSockets (live seat counts were later approved and built with Server-Sent Events, ADR-022), multi-currency, waitlists, event images, admin user management, pagination. Any of these would be added only as an approved enhancement.
