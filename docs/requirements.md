# Requirements Specification

**Source of truth:** `docs/assignment.pdf` (Incubyte "TDD Kata: Event Ticket Booking System", 4 pages).
**Phase:** 1 — Requirement Analysis. Status: **reviewed and approved by the developer on 2026-12-10.** Essential decisions are recorded in `docs/assumptions.md` (AMB-01, 02, 07, 17, 22).

Related documents:
- `docs/business-rules.md` — business rules and invariants (BR-xx)
- `docs/edge-cases.md` — edge-case matrix per module (EC-xx)
- `docs/assumptions.md` — ambiguities, interpretations and defaults (AMB-xx)

## How to read this document

Every requirement has a **Source** tag:

| Tag | Meaning |
|---|---|
| **A** | Explicitly stated in the assignment PDF. Mandatory. |
| **C** | Stated in `CLAUDE.md` (project constraints chosen by the developer). Mandatory for this project, not for the assessment. |
| **R** | Engineering recommendation. Not required by the assignment; can be dropped. |

Wording marked with quotation marks is copied from the assignment.

---

## 1. Functional requirements

### 1.1 Platform and persistence

| ID | Requirement | Source |
|---|---|---|
| FR-PLT-01 | Backend is a RESTful API built with Node.js/TypeScript + Express (one of the allowed stacks). | A (stack choice C) |
| FR-PLT-02 | The application "must connect to a database"; "an in-memory database is not sufficient". PostgreSQL is used. | A (PostgreSQL C) |
| FR-PLT-03 | Frontend is a single-page application using "HTML5, CSS3, Tailwind, and React". | A |

### 1.2 Authentication

| ID | Requirement | Source |
|---|---|---|
| FR-AUTH-01 | `POST /api/auth/register` — users can register. | A |
| FR-AUTH-02 | `POST /api/auth/login` — users can log in. | A |
| FR-AUTH-03 | Token-based authentication (e.g. JWT) secures the protected endpoints. All event and booking endpoints, including listing and search, require a token (AMB-01, decided). | A |
| FR-AUTH-04 | Two roles exist: regular user and Admin. Admin-only endpoints reject non-admins. | A (implied by "Admin only") |
| FR-AUTH-05 | Public registration can never create an Admin. Admins are created by an idempotent seed script from `ADMIN_EMAIL` / `ADMIN_PASSWORD` environment variables (AMB-02, decided). | C |
| FR-AUTH-06 | Passwords are stored hashed, never in plain text. | C |

### 1.3 Events (all "Protected")

| ID | Requirement | Source |
|---|---|---|
| FR-EVT-01 | Each event has: unique ID, event code, name, venue, category (e.g. concert, conference, sports, theatre), date and time, ticket price, number of seats available. | A |
| FR-EVT-02 | `POST /api/events` — add a new event. **Admin only.** | A |
| FR-EVT-03 | `GET /api/events` — view a list of all **upcoming** events. | A |
| FR-EVT-04 | `GET /api/events/search` — search events by **name, venue, category, date range, or price range**. | A |
| FR-EVT-05 | `PUT /api/events/:id` — update an event's details. **Admin only.** | A |
| FR-EVT-06 | `DELETE /api/events/:id` — delete an event. **Admin only.** Implemented as a soft delete that preserves booking history (AMB-07, decided). | A |
| FR-EVT-07 | Event codes are unique; create/update with an existing code is rejected with a clear error (BR-01). | A |

### 1.4 Bookings and inventory (all "Protected")

| ID | Requirement | Source |
|---|---|---|
| FR-BKG-01 | `POST /api/events/:id/book` with body `{ "tickets": n }` books tickets; seats available decrease by `n`. | A |
| FR-BKG-02 | `POST /api/events/:id/add-seats` with body `{ "seats": n }` adds seats to an event. **Admin only.** | A |
| FR-BKG-03 | `GET /api/bookings/me` — view the logged-in user's bookings. Bookings of removed events remain listed and are flagged as removed (AMB-07). | A |
| FR-BKG-04 | `POST /api/bookings/:id/cancel` — cancel a booking, "only the user who made it". | A |
| FR-BKG-05 | Ticket count must be a whole number ≥ 1 and ≤ seats available; otherwise rejected with a clear error and seats unchanged (BR-02, BR-03). | A |
| FR-BKG-06 | Events whose date and time have passed cannot be booked (BR-04). | A |
| FR-BKG-07 | Each successful booking stores user, event, number of tickets, total price (price at booking time × tickets), booking date/time, status (`confirmed` / `cancelled`) (BR-05, BR-06). | A |
| FR-BKG-08 | Cancellation only before the event starts; marks booking `cancelled`; returns its tickets to seats available; cannot be cancelled twice (BR-07…BR-10). | A |

### 1.5 Frontend

| ID | Requirement | Source |
|---|---|---|
| FR-FE-01 | User registration form. | A |
| FR-FE-02 | User login form. | A |
| FR-FE-03 | Dashboard or homepage displaying all upcoming events. | A |
| FR-FE-04 | Search and filter events. | A |
| FR-FE-05 | A "Book" button on each event letting the user choose how many tickets to book. | A |
| FR-FE-06 | The "Book" button is disabled if the event is sold out or has already started. | A |
| FR-FE-07 | A "My Bookings" page listing the logged-in user's bookings. | A |
| FR-FE-08 | A "Cancel" button on bookings that can still be cancelled. | A |
| FR-FE-09 | Admin UI: add event. | A |
| FR-FE-10 | Admin UI: update event. | A |
| FR-FE-11 | Admin UI: delete event. | A |
| FR-FE-12 | Admin UI: add seats. | A |
| FR-FE-13 | Visually appealing, responsive, great user experience. | A |
| FR-FE-14 | Admin-only UI is hidden from non-admins (server still enforces). | R |
| FR-FE-15 | Clear display of API error messages (e.g. "Only 3 seats left"). | R (supports "clear error") |

---

## 2. Non-functional requirements

| ID | Requirement | Category | Source |
|---|---|---|---|
| NFR-01 | Write tests before implementation; visible Red-Green-Refactor in commit history, "especially for the backend logic". | Testability / process | A |
| NFR-02 | "Aim for high test coverage with meaningful test cases." Target: ≥ 90 % line coverage on backend domain/service code (target is R). | Testability | A (target R) |
| NFR-03 | Clean, readable, maintainable code; SOLID; meaningful comments; clear naming. | Maintainability | A |
| NFR-04 | Responsive UI that works on mobile, tablet and desktop widths. | Responsiveness | A |
| NFR-05 | Protected endpoints require a valid token; admin endpoints require Admin role. | Security | A |
| NFR-06 | Password hashing (bcrypt/argon2), JWT signature + expiry verification, secrets from environment only. | Security | C |
| NFR-07 | Input validation on every request body, path and query parameter (Zod). | Security / reliability | C |
| NFR-08 | Rate limiting, at minimum on auth endpoints. | Security | C |
| NFR-09 | No stack traces or internal details in production error responses; consistent error shape. | Security / UX | C |
| NFR-10 | Booking and cancellation are atomic; concurrent bookings never oversell (seats never negative). | Reliability | C (derived from A's "must not exceed the seats available") |
| NFR-11 | Database constraints (PK, FK, unique, check) back every critical invariant. | Reliability | C |
| NFR-12 | Fail-safe errors: an unexpected failure never leaves partial state. | Reliability | C |
| NFR-13 | Modular monolith with HTTP / business / persistence separation. | Maintainability | C |
| NFR-14 | Basic accessibility: labelled form fields, keyboard-operable buttons, sufficient contrast. | UX | R |

---

## 3. Process, submission and AI-usage requirements

These are graded deliverables. They must not be lost during development.

| ID | Requirement | Source |
|---|---|---|
| PRC-01 | Use Git; commit frequently with clear, descriptive messages that narrate the development journey. | A |
| PRC-02 | Fresh repository; its **first commit must be dated after receiving the assessment**. Nothing reused from earlier Incubyte katas. | A |
| PRC-03 | Every AI-assisted commit ends with **two empty lines** followed by `Co-authored-by: Claude Code <AI@users.noreply.github.com>` (AMB-17, decided). Added only where the AI actually contributed; never fabricated. | A |
| PRC-04 | README.md includes a clear explanation of the project. | A |
| PRC-05 | README.md includes detailed local setup/run instructions for backend **and** frontend. | A |
| PRC-06 | README.md includes screenshots of the final application. | A |
| PRC-07 | README.md includes a detailed section titled **"My AI Usage"** covering: which tools, how they were used, reflection on impact. Heading is exactly `## My AI Usage`. | A (exact heading C) |
| PRC-08 | A test report showing the results of the test suite. | A |
| PRC-09 | `prompts/` at the repository root contains the AI chat history **exactly as exported/saved** by the tool, for **every** session. No summarising, editing or converting. Credentials, personal information and local file paths may be redacted. If a tool cannot export, paste a complete copy and name the tool. Layout (AMB-22, decided): `prompts/sessions/` holds every Claude Code and ChatGPT session export; `prompts/phase-prompts/` holds the hand-written phase instructions. | A |
| PRC-10 | Submission as a public GitHub link **or** a git bundle (`git bundle create <full-name>.bundle --all`, then `git bundle verify`). All work committed. | A |
| PRC-11 | No plagiarism / code copied from other repositories. | A |
| PRC-12 | (Optional, brownie points) Link to a deployed live application. | A (optional) |
| PRC-13 | Be prepared to discuss AI usage in the interview. | A (not testable) |

---

## 4. Requirements traceability matrix

Status values: **Not started** → **In progress** → **Done (tests passing)**. All rows are *Not started* at the end of Phase 1.

Planned test levels: **U** = unit (Vitest), **I** = API integration against a real PostgreSQL test database (Vitest + Supertest), **C** = React component (React Testing Library), **E** = end-to-end (Playwright), **M** = manual / document check.

### 4.1 Authentication

| Req ID | Acceptance criterion | Module | Planned test cases | Status |
|---|---|---|---|---|
| FR-AUTH-01 | Valid registration returns 201 with user data (no password hash); duplicate email returns 409; invalid email or weak/missing password returns 400. | auth, users | I: register success; I: duplicate email 409; I: invalid payload 400; I: response never contains password/hash | Done (tests passing, Phase 4) |
| FR-AUTH-02 | Correct credentials return 200 and set the JWT in an HttpOnly session cookie (ADR-007); wrong password or unknown email return the same 401 message. | auth | I: login success sets session + CSRF cookies, no token in body; I: wrong password 401; I: unknown email 401 with identical message | Done (tests passing, Phase 4) |
| FR-AUTH-03 | Every event/booking endpoint returns 401 without a token, with a malformed token, with a bad signature, or with an expired token. | auth (middleware) | U: token verify valid/expired/tampered; I: each protected route × no token → 401 (table-driven) | Done (all event and booking routes, table-driven, Phases 5–6) |
| FR-AUTH-04 | Admin-only endpoints return 403 for a regular user and succeed for an admin. | auth (middleware) | I: POST/PUT/DELETE events, add-seats × user → 403; × admin → success | Done for every admin route (all are event/inventory routes; tested table-driven in Phase 5) |
| FR-AUTH-05 | Registration ignores/rejects a `role` field; a newly registered user is always `USER`. Admin exists only via seed/provisioning. | auth, users | I: register with `role: "ADMIN"` → user is USER (or 400); U: seed creates admin from env | Done (tests passing, Phase 4) |
| FR-AUTH-06 | Stored password differs from plaintext and verifies with the hashing library. | auth | U/I: stored hash ≠ password and verifies | Done (tests passing, Phase 4) |

### 4.2 Events

| Req ID | Acceptance criterion | Module | Planned test cases | Status |
|---|---|---|---|---|
| FR-EVT-01 | Event records contain all listed fields with correct types; DB rejects missing required fields. | events | I: created event response has all fields; I/U: schema rejects each missing field | Done (tests passing, Phase 5) |
| FR-EVT-02 | Admin can create an event with valid data (201). Invalid data (missing field, negative price, negative/non-integer seats, unknown category, date in past) → 400. | events | I: create success; I: per-field validation table → 400; I: past date rejected (AMB-09) | Done (tests passing, Phase 5) |
| FR-EVT-03 | Returns only events whose date/time is in the future, ordered by soonest first; past events excluded. | events | I: mixed past/future fixture → only future returned, sorted ascending; I: empty list → 200 [] | Done (tests passing, Phase 5) |
| FR-EVT-04 | Each filter works alone and combined: name (partial, case-insensitive), venue (partial, case-insensitive), category (exact), date range (inclusive), price range (inclusive). Invalid ranges (min > max, bad date) → 400. No filters → same as upcoming list. | events | I: one test per filter; I: combined filters (AND); I: min>max → 400; I: non-numeric price → 400; I: no match → [] | Done (tests passing, Phase 5) |
| FR-EVT-05 | Admin can update an event's details (200); missing event → 404; invalid data → 400; price change does not alter existing bookings' total price. | events | I: update success; I: 404; I: validation 400; I: price change leaves booking totalPrice unchanged | Done (tests passing, Phase 5) |
| FR-EVT-06 | Admin delete sets `deletedAt` (200/204); the event no longer appears in list/search and cannot be booked, updated, given seats or deleted again (404); its bookings still exist and appear in the owner's My Bookings flagged as removed. | events | I: delete then list/search exclude it; I: book/update/add-seats/delete on deleted → 404; I: bookings preserved and returned with `eventRemoved: true`; I: missing event 404 | Done (Phases 5–6: booking a deleted event → 404; bookings listed with event.removed = true) |
| FR-EVT-07 | Creating or updating with a duplicate event code → 409 with a clear message; updating an event with its own unchanged code succeeds; DB unique constraint is enforced even if service check is bypassed. | events | I: create duplicate → 409; I: update to another event's code → 409; I: update keeping own code → 200; I: case variant duplicate per AMB-05; I: concurrent creates with same code → exactly one succeeds | Done (tests passing, Phase 5) |

### 4.3 Bookings and inventory

| Req ID | Acceptance criterion | Module | Planned test cases | Status |
|---|---|---|---|---|
| FR-BKG-01 | Booking `n` valid tickets returns 201 with the booking; event seats decrease by exactly `n`. | bookings, inventory | I: book 2 of 10 → seats 8, booking returned | Done (tests passing, Phase 6) |
| FR-BKG-02 | Admin adding `n` (whole number ≥ 1) seats increases seats by `n`; invalid `n` → 400; missing event → 404; user → 403. | inventory | I: add 50 → +50; I: 0 / -1 / 1.5 / "5" / missing → 400; I: 404; I: 403 | Done (tests passing, Phase 5) |
| FR-BKG-03 | Returns only the caller's bookings (confirmed and cancelled), each with event summary, tickets, totalPrice, bookedAt, status, and a removed-event flag; newest first. | bookings | I: two users' bookings → each sees only own; I: includes cancelled; I: includes bookings of soft-deleted events, flagged; I: empty → [] | Done (tests passing, Phase 6) |
| FR-BKG-04 | Owner can cancel (200); another user → 403 (AMB-13); missing booking → 404. | bookings | I: owner cancels; I: other user 403; I: admin who is not owner 403; I: 404 | Done (tests passing, Phase 6) |
| FR-BKG-05 | tickets = 0, negative, decimal, string, null, missing, or > seats available → 400/409 with a clear message, and seats unchanged and no booking row created. | bookings | U: tickets validation table; I: each invalid → error AND seats unchanged AND bookings count unchanged; I: tickets == seats available → success, seats 0 | Done (tests passing, Phase 6) |
| FR-BKG-06 | Booking an event whose start time ≤ now → rejected; seats unchanged. | bookings | U: event-started check with injected clock (boundary: exactly now, 1 ms before/after); I: past event → 409 | Done (tests passing, Phase 6) |
| FR-BKG-07 | Booking row stores userId, eventId, tickets, totalPrice = price × tickets (snapshot), bookedAt, status `confirmed`. | bookings | U: total price calculation incl. decimal prices; I: row fields persisted; I: later event price change does not change totalPrice | Done (tests passing, Phase 6) |
| FR-BKG-08 | Cancel before start: status → `cancelled`, seats += tickets, atomically. Cancel after start → rejected. Second cancel → 409, seats not restored twice. | bookings, inventory | I: cancel restores seats; I: cancel after start → 409; I: double cancel → 409 and seats unchanged; I: concurrent double cancel → one success, seats restored once | Done (tests passing, Phase 6) |
| NFR-10 | Under concurrent booking requests, total booked tickets never exceed seats; seats never negative. | bookings, inventory | I: N parallel bookings for last seats → exactly the possible number succeed, seats = 0, never negative; DB check `seats_available >= 0` | Done (Phase 6: concurrency tests for Scenarios A/B/C and more, each repeated; verified to fail with the safeguards removed) |

### 4.4 Frontend

| Req ID | Acceptance criterion | Module | Planned test cases | Status |
|---|---|---|---|---|
| FR-FE-01 | Register form submits name/email/password; shows field validation and server errors; on success the user can log in. | fe: auth | C: renders fields; C: shows server error; E: register → login flow | Done (Phase 7: RTL `auth.test.tsx`; E2E register in the UI) |
| FR-FE-02 | Login form stores the token and navigates to events; wrong credentials show an error. | fe: auth | C: error display; E: login happy path | Done (Phase 7: RTL; E2E login. Session is the HttpOnly cookie (ADR-007), not a stored token) |
| FR-FE-03 | Homepage lists upcoming events with all key fields (name, venue, category, date/time, price, seats). | fe: events | C: renders list from mocked API; C: empty and loading and error states | Done (Phase 7: RTL `EventsPage.test.tsx` incl. loading/empty/error; E2E) |
| FR-FE-04 | Filters for name, venue, category, date range, price range call the search endpoint and update the list. | fe: events | C: changing filters builds correct query; E: search narrows results | Done (Phase 7: RTL filters → query and URL; E2E search) |
| FR-FE-05 | Each event has a "Book" button; user picks a quantity (1…seats available) and confirms; success updates seats shown. | fe: booking | C: quantity input bounds; E: book tickets end-to-end | Done (Phase 7: RTL `booking.test.tsx`; E2E book 2 tickets) |
| FR-FE-06 | "Book" disabled when seats = 0 or start time ≤ now. | fe: booking | C: disabled when sold out; C: disabled when started (injected clock) | Done (Phase 7: RTL sold out / started (fixed clock); E2E sold out) |
| FR-FE-07 | My Bookings lists the user's bookings with event, tickets, total price, booked date, status; bookings of removed events show an "Event removed" label. | fe: bookings | C: renders bookings; C: removed-event label; E: booking appears after booking | Done (Phase 7: RTL `MyBookingsPage.test.tsx` incl. Event removed; E2E) |
| FR-FE-08 | "Cancel" shown only for confirmed bookings of events not yet started; cancelling updates status. | fe: bookings | C: Cancel visibility rules; E: cancel flow | Done (Phase 7: RTL cancel rules and flow; E2E cancel) |
| FR-FE-09…12 | Admin can add, update, delete events and add seats through forms; non-admins don't see these controls. | fe: admin | C: forms validate and submit; C: hidden for USER; E: admin create → appears in list | Done (Phase 7: RTL `admin.test.tsx`; E2E create → edit → add seats → delete) |
| FR-FE-13 | Layout usable at 375 px, 768 px and 1280 px; no horizontal scroll; consistent visual design. | fe: all | E: Playwright viewport screenshots; M: visual review | Done (Phase 7: E2E no sideways scroll at 375/768/1280 px; screenshots in `docs/screenshots`; manual review) |

### 4.5 Non-functional and process

| Req ID | Acceptance criterion | Module | Planned check | Status |
|---|---|---|---|---|
| FR-PLT-01 | Backend runs as an Express + TypeScript server exposing the endpoints under `/api`. | backend | I: health/smoke test via Supertest | Done (tests passing, Phase 3) |
| FR-PLT-02 | Data persists in PostgreSQL across server restarts; tests run against a real PostgreSQL test database, not in-memory. | database | I: integration suite uses PostgreSQL; M: restart check | Not started |
| FR-PLT-03 | Frontend is a React SPA styled with Tailwind; client-side routing without full page reloads. | frontend | C: router renders pages; M: review | Done (Phase 7: React SPA with React Router; RTL route tests) |
| FR-FE-14 | Admin navigation and controls are absent for role USER. | fe: admin | C: role-based rendering | Done (Phase 7: RTL admin link/route hidden for users; E2E UI and API 403) |
| FR-FE-15 | API error messages are shown to the user verbatim and accessibly. | fe: all | C: error banner shows server message | Done (Phase 7: RTL server messages shown in alerts/fields; E2E 409 and CSRF messages) |
| NFR-04 | Same as FR-FE-13. | frontend | E: viewport tests | Done (Phase 7: see FR-FE-13) |
| NFR-05, NFR-06 | See FR-AUTH-03/04/06; JWT secret read from env; startup fails without it. | auth, config | U: config validation; I: auth tests | In progress (config and auth tests pass; per-route checks follow FR-AUTH-03/04) |
| NFR-10, NFR-12 | See FR-BKG-08 and the concurrency row; forced failure mid-transaction leaves no partial state. | bookings | I: injected failure → rollback verified | Done (Phase 6: failures injected after earlier writes roll back booking and cancellation) |
| NFR-14 | Forms have labels; buttons are keyboard-operable. | frontend | C: queries by label/role (RTL) | Done (Phase 7: every RTL and E2E test finds controls by label or role; dialogs close with Escape and return focus) |
| NFR-01 | Git history shows test commits preceding implementation commits for backend features. | process | M: `git log` review | Not started |
| NFR-02 | Coverage report generated; backend service coverage ≥ target. | all | Vitest coverage report | Not started |
| NFR-03, NFR-13 | Lint passes; modules separated into routes/controllers, services, repositories. | all | Lint/typecheck in CI script; M: review | Not started |
| NFR-07 | Every endpoint validates input; malformed JSON → 400. | all | I: malformed JSON body → 400 | Done (every API endpoint validates body, path and query; malformed JSON → 400) |
| NFR-08 | Exceeding the auth rate limit → 429. | auth | I: N+1 login attempts → 429 | Done (tests passing, Phase 4) |
| NFR-09 | Unexpected errors return a generic 500 body without stack trace when `NODE_ENV=production`. | http | I: forced error → 500 generic body | Done (tests passing; the handler is generic in every environment) |
| NFR-11 | Constraints exist in migrations (unique code, FKs, check seats ≥ 0, check tickets ≥ 1, status enum). | database | I: direct DB insert violating each constraint fails | Done (tests passing, Phase 3) |
| PRC-01…03 | Frequent commits; AI trailer on each AI-assisted commit with two blank lines before it. | process | M: `git log --format=%B` review | Not started |
| PRC-04…08 | README has explanation, setup (backend + frontend), screenshots, `## My AI Usage`, test report. | docs | M: checklist in Phase 9 | Not started |
| PRC-09 | `prompts/sessions/` contains the unedited export of every Claude Code and ChatGPT session used; only credentials, personal data and local paths redacted. | process | M: session checklist in Phase 9 | In progress (folders created; exports pending) |
| PRC-10 | Bundle created and `git bundle verify` reports OK, or public repo link works. | process | M: Phase 9 | Not started |
| PRC-11 | All code written in this repository; no third-party repository code copied. | process | M: review | Not started |
| PRC-12 | (Optional) Deployed URL listed in README and reachable. | process | M: Phase 9, only if chosen | Not started |
| PRC-13 | Developer can explain AI usage; not testable in code. | process | M: README "My AI Usage" supports it | Not started |
