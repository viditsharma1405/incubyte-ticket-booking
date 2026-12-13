# Engineering Context

## Project

Incubyte TDD Kata: Event Ticket Booking System. Spec: `docs/assignment.pdf` (authoritative). Project rules: `CLAUDE.md`.

## Current Status

- Current phase: **Submission-ready (2026-12-13).** Phase 14 and the post-phase requests are done and verified in a clean clone; deployed at https://event-tickets-r964.onrender.com; public repo viditsharma1405/incubyte-ticket-booking. Remaining: the final session export after the session ends (see AI session preservation). (developer request 2026-12-13: "add a feature that allows user to partially cancel the tickets, and when ticket is available in waitlist it get updated real time without refreshing the page and add test cases accordingly"; developer chose a cancellation history table and "My Waitlist + alert"; ADR-027, ADR-028, AMB-46…48). This **reverses the Phase 7 decision "Partial cancellation: not adopted"** and the Phase 13 out-of-scope note. No phase prompt file: the request came in the session.
- Phase 13 — Admin analytics (V2): complete, awaiting the developer's review (2026-12-13; not pushed, not deployed; ADR-026, AMB-38…45). **Phase 12 (notifications) was intentionally skipped by the developer** on 2026-12-13 and is not implemented: no confirmations, reminders, change emails or notification history. Phase 13 keeps its original number.
- Phase 11 — Waitlist (V2): complete (2026-12-13), review follow-up done (final Phase 11 HEAD `6d41cbd`); not pushed, not deployed.
- Before V2: **Enhancements after Phase 8 — venues (ADR-019), generated event codes (ADR-020), the customer UI redesign (ADR-021) and live seat counts (ADR-022): complete, awaiting the developer's review** (not pushed). Phase 8 hardening itself is also still awaiting final review.
- Completed phases: Phase 1 (approved 2026-12-10); Phase 2 (approved 2026-12-10; ADR-001…015 Accepted); Phase 3 (approved 2026-12-11); Phase 4 (approved 2026-12-11); Phase 5 (approved 2026-12-11); Phase 6 (approved 2026-12-11); Phase 7 (approved 2026-12-11)
- Phase prompt files (exact names, `prompts/phase-prompts/`): `phase-01-requirements.md`, `phase-02-architecture.md`, `phase-03-foundation.md`, `phase-04-auth.md` (not `phase-04-authentication.md`), `phase-05-events.md`, `phase-06-booking.md`, `phase-07-frontend.md`, `phase-08-hardening.md`, `phase-09-submission.md`, `phase-10-v2-architecture.md`, `phase-10-architecture-corrections.md`, `phase-11-waitlist.md`, `phase-13-admin-analytics.md` (no Phase 12 prompt: skipped) (the Phase 11 prompt was saved one folder too deep, in `prompts/phase-prompts/prompts/phase-prompts/`; moved unchanged to `prompts/phase-prompts/` on 2026-12-13)
- Next: the developer's review of Phase 13; then (with approval) export the session into `prompts/sessions/`, add a GitHub remote and push

## Documents

- Phase 1 (approved): `requirements.md` (+ traceability matrix), `business-rules.md`, `edge-cases.md`, `assumptions.md`
- Phase 2 (approved): `architecture.md`, `database-design.md`, `api-design.md`, `testing-strategy.md`, `engineering-decisions.md` (ADR-001…015, all Accepted)
- Phase 7: `api-design.md` endpoint 15 (`GET /api/events/:id`); `architecture.md` §8 "As implemented"; requirements matrix FR-FE-01…15, NFR-04, NFR-14, FR-PLT-03 done; README status, screenshots, UI overview and E2E instructions; `docs/screenshots/` (7 pages × 3 widths)
- Phase 6: ADR-003 "Implementation and verification (Phase 6)" (transactions, isolation, pool, concurrency evidence, what each safety layer catches); `api-design.md` §6 implementation notes (check order, messages); requirements matrix statuses; README status and bookings section; `.env.example` MAX_TICKETS_PER_BOOKING
- Phase 5: `api-design.md` §4–5 implementation notes (wildcard escaping, conditional UPDATEs, events-with-bookings deletion policy, add-seats transaction); ADR-004 Phase 5 confirmation (computed capacity = "total seats"); AMB-20 confirmation (no pagination); requirements matrix statuses; README status and events note
- Phase 4: `authentication.md` (flow, cookies, middleware order, seed, curl, test map); `api-design.md` §1.6 rate limits added (old §1.6 is now §1.7); ADR-008 implementation note; requirements matrix statuses updated (also Phase 3 rows FR-PLT-01, NFR-11)

## Approved decisions

- Phase 1: AMB-01 all event endpoints need a session; AMB-02 admin via seed script from env; AMB-07 soft delete; AMB-17 trailer `Co-authored-by: Claude Code <AI@users.noreply.github.com>` after two blank lines (`git commit --cleanup=verbatim`); AMB-22 `prompts/phase-prompts/` + `prompts/sessions/`.
- Phase 2 review: modular monolith; modules auth/users/events/inventory/bookings; routes → controller → service → repository; `SELECT … FOR UPDATE`; Decimal money + price snapshot; soft delete with codes reserved permanently; bookings of deleted events stay confirmed and owners can cancel before start (seats return to the hidden event); 409 for conflicts; Express 5; PostgreSQL in Docker on 5433; optional health endpoint.

## V2 decisions (Phase 10, approved 2026-12-13)

- Scope: A FIFO waitlist (Phase 11, built), B email notifications via Resend (Phase 12, **skipped by the developer**), C admin analytics (Phase 13). Analytics shows booking value, never revenue or money collected. Design in the Phase 10 report; ADR-023…026; AMB-28…37.
- **Admins cannot book (AMB-18 unchanged; D1 rejected).** Admins may join, view and leave waitlists; their entries are never notified and are skipped when choosing the next customer (`role = 'user'` filter inside the selection query).
- A waitlist notification is not a reservation: seats stay on sale; notify/expire/close never change `seats_available`. One customer notified per event at a time; window = 30 min or until the start.
- Booking (notified customer), cancellation, admin add-seats and leaving-while-notified write a durable wake-up in their own transaction; the in-process worker processes it (`processEvent` under the event row lock).
- Outbox + worker inside the API process (decision 4); Resend delivery already in Phase 11 (D5); provider-neutral `EmailSender` with a log adapter for dev/tests.
- D2: change notices go to all confirmed bookings at fan-out time (Phase 12). D3: expired entries are final. D4: planning docs committed at the start of Phase 11. No reminders for bookings made before V2 activation (Phase 12).

## Key Phase 2 decisions (Accepted)

- ADR-007: JWT only in cookie `tb_session` (HttpOnly, Secure, SameSite=Strict, Path=/api, 1 h). No localStorage, no token in bodies. Supporting endpoints `GET /api/auth/me`, `POST /api/auth/logout`.
- ADR-014: CSRF = SameSite=Strict + signed double-submit (`tb_csrf` = r.HMAC-SHA256(CSRF_SECRET, r.jti), sent as `X-CSRF-Token` on authenticated POST/PUT/DELETE; verified with timingSafeEqual against the verified session's jti) + Origin check (present `Origin` must exactly equal required config `APP_ORIGIN`) on all state-changing methods. Same-origin deployment (Vite proxy in dev); no CORS.
- ADR-003: lock order always event → booking. Booking checks deleted/started/seats under the event lock + conditional decrement `WHERE seats_available >= n`. Cancel: read event_id → BEGIN → lock event → lock booking → revalidate owner/status/deletion/start → conditional cancel (`WHERE status='confirmed'`, must hit 1 row) → only then increment seats → COMMIT.
- ADR-004/010–013: seat counter on event row; integration tests on real PostgreSQL; factory DI; injectable clock; malformed IDs → 404.
- ADR-015: configurable limits `MAX_TICKETS_PER_BOOKING` (default 100 000, max 1e6) and `MAX_SEATS_PER_EVENT` (capacity, default 1e6, max 1e9), each matched by a DB CHECK ceiling.
- ADR-005 fix: `total_price numeric(16,2)` (the old `numeric(12,2)` could overflow).

## Endpoints

Phase 13 adds 4 (23 in all): `GET /api/admin/analytics/{overview,events,trends,waitlist}` (admin; contracts in `api-design.md` §7d).
Phase 11 adds 3 (19 in all): `POST /api/events/:id/waitlist`, `GET /api/waitlist/me`, `DELETE /api/waitlist/:id` (session; customers and admins; CSRF on POST/DELETE; contracts in `api-design.md` §7c).
Before Phase 11, all 16 implemented (16th: `GET /api/venues`, ADR-019): health, auth (register, login, me, logout), events (`GET /api/events`, `GET /api/events/search`, `GET /api/events/:id`, `POST /api/events`, `PUT /api/events/:id`, `DELETE /api/events/:id`), inventory (`POST /api/events/:id/add-seats`), bookings (`POST /api/events/:id/book`, `GET /api/bookings/me`, `POST /api/bookings/:id/cancel`).
11 from the assessment + optional `GET /api/health` + 2 supporting auth endpoints (`/api/auth/me`, `/api/auth/logout`) + `GET /api/events/:id` (Phase 7, needed by the details page; any role; started events included; deleted/unknown/malformed → 404) = 15.

## Technology Stack (installed in Phase 3; exact versions pinned in package.json)

- Backend: Node ≥ 22.12 (dev: 25.2), TypeScript 6.0.3 (not 7: typescript-eslint 8.75 supports < 6.1), Express 5.3.0, Zod 4.6.7, Prisma 7.10.1 + @prisma/adapter-pg + pg 8.23.1 (Prisma 7 requires a driver adapter), helmet 9.0.0. Dev: tsx, Vitest 5.1.2, Supertest 7.3.2, ESLint 10.16 + typescript-eslint 8.75, Prettier 3.10.2.
- Phase 4 added (exact pins): jsonwebtoken 9.0.3, bcryptjs 3.0.3, cookie-parser 1.4.7, express-rate-limit 8.7.6; dev: @types/jsonwebtoken, @types/cookie-parser.
- npm `overrides`: `effect` 3.22.6 (fixes high-severity ReDoS advisory in Prisma CLI dependency, dev-only). `npm audit`: 0 vulnerabilities in both packages.
- Prisma CLI `latest` tag is an RC (8.0.0-rc.42) — deliberately pinned to stable 7.10.1.
- Database: PostgreSQL 16.16 (postgres:16-alpine) via `backend/docker-compose.yml`, bound to 127.0.0.1:5433; init script creates `<POSTGRES_DB>_test`.
- Frontend: React 19.3.1, React Router 8.5.4, Vite 8.4.2, Tailwind 4.3.5 (@tailwindcss/vite), TypeScript 6.0.3; Vitest + jsdom + RTL 16 + jest-dom 8; ESLint (replaced the template's oxlint to match the approved stack). Phase 7 added only `@playwright/test` 1.66.0 (dev; Chromium downloaded to the user cache with `npx playwright install chromium`). No runtime dependencies were added.

## Database Design

- `users`(id, name, email unique lowercase, password_hash, role user|admin, timestamps)
- `events`(id, code unique incl. deleted, name, venue, category enum, starts_at, ticket_price numeric(10,2) ≥ 0, seats_available int 0..1e9, timestamps, deleted_at)
- `bookings`(id, user_id FK RESTRICT, event_id FK RESTRICT, tickets 1..1e6, unit_price numeric(10,2), total_price numeric(16,2) = unit_price × tickets, status confirmed|cancelled, booked_at, cancelled_at iff cancelled)
- CHECKs and partial indexes added by migration SQL.
- Phase 11 (`20261212201957_waitlist`): `waitlist_entries` (identity `seq`, one active entry per user and event, status CHECKs), `waitlist_wakeups` (PK `event_id`), `notification_outbox` (unique `dedupe_key`, lease and status CHECKs, attempts 0..20), `notification_attempts` (unique (outbox_id, attempt_no), CASCADE). Applied to the local dev database on 2026-12-13.

## Key Business Invariants

Unique event code (permanent); tickets integer ≥ 1 and ≤ seats; no booking of started or deleted events; price snapshot; atomic book/cancel/add-seats; no overselling; owner-only cancel before start, exactly once; capacity (seats + Σ confirmed) changes only via add-seats and stays ≤ MAX_SEATS_PER_EVENT.

## Implemented in Phase 11 (waitlist, 2026-12-13)

- Backend modules `waitlist` (API, hooks, queue/`processEvent`, availability preparer), `notifications` (outbox, delivery, `EmailSender`, Resend 6.44.0 and log senders, template), `worker` (`createWorker` start/stop/tick); `src/background.ts` wires them; `server.ts` starts the worker after `listen` and stops it on shutdown. Bookings and inventory expose hook ports (`BookingHooks`, `InventoryHooks`); booking stays `requireRole('user')`.
- Settings: `WAITLIST_*`, `WORKER_*`, `EMAIL_*`, `RESEND_*`, `NOTIFICATION_*` (validated; production requires `EMAIL_PROVIDER=resend` with key and sender).
- Frontend: Join the waitlist on sold-out events (both roles; admin note), `/waitlist` My Waitlist for both roles (nav link), Leave.
- E2E runs the backend with `EMAIL_PROVIDER=log`, `WORKER_POLL_INTERVAL_MS=200`.
- Commits `5a53f84` (planning docs) … `71ea478` and the final status commit (see `git log`).

## Shared test customers on the live site (developer request 2026-12-13)

- `demo.user1..3@example.com`, password `DemoUser@2026` (deliberately public, listed in the README), registered through the live API on 2026-12-13 and checked with a login. Ordinary customer accounts: anyone can change their bookings and waitlists. They live only in the Render database (not seeded at start), so they are gone if that database is recreated (the free database expires after 30 days); register them again then.

## Admin UI without waitlists (developer request 2026-12-13, AMB-36 revised)

- First "remove the my waitlist option from admin panel" (`a234e00` red → `313a661`: nav link hidden), then "remove the complete my waitlist option" (`a2c6666` red → this change): no join button or status for admins on cards and event pages; `/waitlist` is customer-only (`RequireCustomer` → `/admin`). API unchanged. Frontend 258 passed; Playwright waitlist spec 7 passed (incl. the admin journey rewritten, and the turn-alert viewport check from `07d280a`, now confirmed in a browser).

## Demo admin button (developer request 2026-12-13, ADR-030)

- Developer: a one-click admin login for evaluators, "also on the live site" (chosen knowing anyone with the link becomes admin). `bd578e7` (red) → `b29ce0c` backend (1014 passed) → `65f0e32` (red) → `f9a34a9` login page button (258 passed); then `start.sh` seeds "Demo Admin" with a random password per start and `render.yaml` turns it on. Checked in the production image: both admins created, warnings logged, one click gives an admin session, a restart rotates the demo password, screenshots at 1280 and 390 px. Not covered by e2e (the Playwright API runs with the switch off).

## Deployment (developer request 2026-12-13, ADR-029): live at https://event-tickets-r964.onrender.com

- Developer: "now lets deploy this"; chose Render, the API serving the app, and log-only email (`ALLOW_LOG_EMAIL_IN_PRODUCTION`). Deployment itself needs the developer's GitHub repository and Render account (Blueprint from `render.yaml`).
- Done: `df81642` (ADR-029) → `50fe499` (red) → `b62ed8b` (`FRONTEND_DIST_DIR` static serving, `ALLOW_LOG_EMAIL_IN_PRODUCTION`, start-up warning; backend 1000 passed), then `Dockerfile`, `.dockerignore`, `backend/docker/start.sh`, `render.yaml`.
- Checked locally (2026-12-13): image built; on an empty database the container applied all 8 migrations, created the admin, logged the email warning, served the app (index no-cache, assets immutable) and passed a scripted journey with Secure cookies, CSRF and the live stream (admin creates event; customer registers, books 3, cancels 1; seats 8). Three Dockerfile problems were found and fixed that way: missing OpenSSL, the Prisma engine downloaded at run time, and `prisma generate` running before `tsconfig.json` was copied (it then emitted `.ts` imports). Check container, database, secrets file and image were removed; `docker builder prune` also cleared the Docker build cache of other local projects (rebuildable cache only).
- The developer pushed to GitHub (public `viditsharma1405/incubyte-ticket-booking`) and created the Render Blueprint. Checked from outside on 2026-12-13 without creating data: health ok, SPA and client routes, CSP/HSTS/nosniff/frame headers, immutable assets, http→https redirect, 401 JSON when logged out, cross-origin write 403. Not yet checked by me: logged-in flows and SSE through Render's proxy (needs the admin login). `TRUST_PROXY=1` for Render is unverified until the first deploy (check that rate-limit logs show client addresses).

## Implemented in Phase 14 (partial cancellation and live waitlist, 2026-12-13)

- Plan `f0eabe2` (ADR-027, ADR-028, AMB-46…48, BR-31/32, EC-PC/EC-LW). Backend: `3b93759` (red) → `f9f8f08` partial cancel (migration `20261213090000_partial_cancellation`: `bookings.cancelled_tickets` + 2 CHECKs, `booking_cancellations` + backfill, `bookings_cancelled_at_idx` dropped); `aa56074` → `28003c6` analytics by ticket and by cancellation time; `6c32e85` → `8a97eb9` live waitlist (migration `20261213100000_waitlist_live_notify`: trigger `waitlist_entries_notify`; `waitlist` frames on `GET /api/live/seats`). Frontend: `9a54e2e` → `d65d112` cancel count picker and partly cancelled stub; `23e3785` → `e1d6080` live My Waitlist and `TurnAlert`; `2c3b1ae` e2e; `3c65b2f` → `07d280a` alert pinned to the viewport, invalid-count text.
- API: cancel body `{ tickets? }` (none = all remaining), 409 `TOO_MANY_TICKETS`; Booking adds `cancelledTickets`, `confirmedTickets`, `confirmedTotal`, `cancellations[]`. Add-seats capacity counts booked − cancelled.
- Dev database: both migrations applied 2026-12-13; row fingerprints of users/events/bookings (as-booked columns)/waitlist/outbox identical before and after the first; 5 earlier cancellations got history rows; the second is trigger-only. Backfill first checked on a pg_dump copy (dropped).
- Honest notes: commit `d65d112` says 238 frontend tests, the run had 239. The `ticketsToCancel` unit tests and the live resync test were written after the code (integration tests were the red step). Test corrections in green commits are listed in their messages (old body-ignored test, rows the new CHECK rejects, a 400.00 expectation, "30 minutes" wording, waiting for the fake stream). A probe script against the dev app joined ART GALLERY's waitlist by mistake at 08:32 UTC and was notified ahead of the developer's account; it was made to leave through the API (the developer's re-joined entry was then notified at 08:33:37) and its user, entry and outbox rows were deleted. Analytics queries were not re-measured with EXPLAIN on a large data set. Not covered by tests: the stream's failed-waitlist-load branch and the malformed waitlist notification warning.

## Implemented in Phase 13 (admin analytics, 2026-12-13)

- Backend module `analytics` (routes → service → repository; imports no business module): `GET /api/admin/analytics/{overview,events,trends,waitlist}`, admin only (401/403/200), read-only, four parameterized aggregate statements (`Prisma.sql`). India-day bounds `(date)::timestamp AT TIME ZONE 'Asia/Kolkata'` compared with raw columns; money summed and formatted in SQL (`numeric(18,2)::text`); rates half-up to 1 decimal, `null` at 0. Query params validated by Zod (`YYYY-MM-DD`, UUID, `day|week|month`); defaults and the limit (`ANALYTICS_MAX_RANGE_DAYS`, 366) resolved from the clock (`analytics.dates.ts`).
- Migration `20261212214515_analytics_indexes`: `bookings_booked_at_idx`, partial `bookings_cancelled_at_idx`; chosen from `EXPLAIN ANALYZE` on 600 000 generated bookings (`database-design.md` 8b). Applied to the dev database 2026-12-12 21:46 UTC; row-by-row hashes of all business tables identical before and after (users 5, events 3, bookings 12, venues 31, waitlist/outbox 0 — bookings were 11 at the Phase 11 review; the 12th predates this migration).
- Frontend `/analytics` (admin nav item, `RequireAdmin`): filters in the URL, explicit default range, overview cards, SVG trend chart (validated palette, tooltip, keyboard, table view), sortable event table (narrow screens move venue/status under the name), waitlist metrics, loading/empty/error-retry states. Checked in a browser at 390/820/1280 px against the dev data.
- Commits: `99837f1` planning docs; `e440b5f` red / `fd434c5` dates + env; `5555b38` red / `b5d4d8d` endpoints; `06c5b0f` query refactor (JIT); `9cf0e28` red / `5f9cdb2` indexes; `6b0feda` red / `e5477a2` dashboard; `7094674` e2e.
- Honest notes: (1) one backend expectation had wrong arithmetic and was corrected in the green commit (`b5d4d8d`, explained there); (2) `percentage()` and `ticks()` unit tests were written with or after their functions; (3) the API module `src/api/analytics.ts` was written just before its endpoint test, which passed at once; (4) the message of `7094674` says the `From`/`To` label clash came from the trend table header — wrong: it was the waitlist card "Cus**to**mers joined" (Playwright's label match is a case-insensitive substring). The fix (exact matching) stands; history not rewritten.

## Developer report after Phase 13 (2026-12-13): no waitlist option on sold-out cards

- Report: "even after sold out there is no option of getting into waitlist". Cause: the events list card showed only a disabled "Sold out" button (nothing for admins); "Join the waitlist" existed only on the details page behind "Details". The API and the details page worked.
- Fix: `b25e980` (red) / the `fix(frontend): sold-out event cards offer the waitlist` commit: sold-out, upcoming cards show "Join waitlist" → details page, for both roles. Old-behaviour assertions updated in `EventsPage.test.tsx`, `e2e/customer.spec.ts`, `e2e/live.spec.ts`. Frontend 228 passed; Playwright 20 passed; checked in the running app.
- Second report: "after clicking join waitlist, it shows sold out and there is no update on my waitlist page". The card link only opened the details page, whose disabled Sold out button sits above the real join button. Fix: `e8fc842` (red) / `fix(frontend): Join waitlist on a sold-out card joins at once`: the card joins via the API and confirms on the card (position, not held, My Waitlist link; admin, already-joined, seats-back and error cases). Frontend 232 passed; Playwright 20 passed. Afterwards the dev data showed the developer's own customer joins on ART GALLERY, then a notification, a booking and a second notification: the full V2 flow working.

## Phase 11 review follow-up (2026-12-13)

- **HEAD and verification:** the first clean clone verified `71ea478` because the next commit (`9e80a8a`) recorded those results and changed only 3 Markdown files. After the review changes, `ef99f12` (final code) was verified on a clean clone (results below), and the commit recording them was verified the same way.
- **Concurrency review:** the six race tests (`12c5ffe`) use independent pooled connections, and the four workers overlapped in time in 30/30 measured rounds. Gap found: join vs cancellation resolved join-first 60/60 and booking vs expiry expiry-first 40/40. `waitlist-lock-order.test.ts` (`8e2f619`) forces the other orderings with a row lock held on a separate connection, with blocked requests confirmed in `pg_stat_activity`. Mutation checks: removing SKIP LOCKED or the join's event lock makes a test fail.
- **Shutdown:** `src/shutdown.ts` (`b1d643a` red, `ef99f12`): HTTP stop and drain (at most grace − worker stop − 1 s, then force-close) → worker stop → pool and seat feed close → exit 0; hard exit 1 at 10 s. `WORKER_STOP_TIMEOUT_MS` ≤ 8000. Checked on the compiled server: a request in flight was answered before exit; a 30 s upload was force-closed at 4 s, exit 0 at 4.03 s.
- **Dev database:** `20261212201957_waitlist` applied 2026-12-12 20:49:20 UTC (finished, not rolled back; 5/5 migrations; up to date). The migration only creates types, tables, indexes and constraints on the four new tables, with no UPDATE, DELETE, INSERT, DROP or TRUNCATE. The last V1 row change (booking and event) was at 20:27:19 UTC, before the migration. The waitlist tables are empty. V1 counts: 5 users, 3 events, 11 bookings (8 confirmed), 31 venues.

## Tests (actual results, 2026-12-13, submission, clean clone of `40ad965` + fresh migrated database)

- Backend 1014 passed (310 unit + 704 integration, 71 files), coverage lines 98.37 % / branches 93.72 %. Frontend 258 passed (24 files), lines 98.38 % / branches 93.49 %. Playwright 22 passed. Typecheck, lint, format, builds, `format:docs:check` ok; `npm audit` 0 (also `--omit=dev`); migrate status up to date, migrate diff exit 0.
- The previous clean-clone run (`805a07f`) had 1 Playwright failure: the extended screenshot spec left a customer waiting, so analytics.spec's empty range showed "Waiting now 1" (by design). Fixed in `40ad965` (the spec leaves its entries); not an app bug.

## Tests (actual results, 2026-12-13, end of Phase 13, clean clone of `82c360a` + fresh migrated database)

- Backend: **941 passed** (66 files; unit 289, integration 652); coverage statements 97.37 %, branches 94.25 %, functions 97.01 %, lines 98.80 %. Typecheck, ESLint, Prettier, build: ok.
- Frontend: **227 passed** (23 files); statements 97.79 %, branches 93.79 %, functions 97.90 %, lines 98.79 % (the analytics chart's `ResizeObserver` callback is not covered: jsdom has none; checked in a browser). Typecheck, ESLint, Prettier, build: ok.
- Playwright: **20 passed** (1.8 min). Migrations: 6, up to date; `migrate diff` exit 0. `npm audit`: 0 vulnerabilities in root, backend, frontend (also `--omit=dev`). `format:docs:check`: ok.
- Earlier runs: the clean clone of `e243565` passed everything but showed frontend coverage at 96.84 % lines / 90.47 % branches, which led to `82c360a` (chart and sorting tests). The first clean clone of `82c360a`, and two local Playwright runs, failed in `screenshots.spec.ts` with one test lasting 9–15 minutes against a 30 s limit: the Mac was on battery at 4 % and entering deep idle (`pmset` log: "DarkWake from Deep Idle"), suspending the processes. On AC power, unchanged code: Playwright 20/20 locally and in the clean clone above.

## Tests (actual results, 2026-12-13, after the Phase 11 review, clean clone of `ef99f12` + fresh migrated database)

- Backend: **886 passed, 0 failed** (61 files: unit 274, integration 612); coverage lines 98.70 %, branches 94.18 %, statements 97.14 %, functions 96.69 %; `shutdown.ts` 100 %.
- Frontend: **189 passed** (18 files); lines 99.1 %, branches 94.78 %. Playwright: **18 passed**.
- Typecheck, lint, format and build pass in both packages; `format:docs:check` passes; `npm audit` 0 vulnerabilities in all three packages (also `--omit=dev`); migrate status up to date and `migrate diff --exit-code` 0.

## Tests (actual results, 2026-12-13, end of Phase 11, clean clone of `71ea478` + fresh migrated database)

- Backend: **876 passed, 0 failed** (59 files: unit 268 in 21 files, integration 608 in 38 files); coverage lines 98.66 %, branches 94.13 %, statements 97.06 %, functions 96.62 %. New modules: notifications 97.75 % lines, waitlist 100 %, worker 100 %. Not covered: the default no-op hooks and two fallback lines in `delivery.ts` (a preparer that throws; a failure while recording an attempt).
- Frontend: **189 passed, 0 failed** (18 files); lines 99.1 %, branches 94.78 %.
- Playwright: **18 passed** (including 3 waitlist journeys).
- Typecheck, ESLint, Prettier and builds pass in both packages; `format:docs:check` passes; `npm audit` 0 vulnerabilities in root, backend and frontend (also `--omit=dev`); `prisma migrate status` up to date and `migrate diff --exit-code` 0 on the fresh database.

## Implemented in Phase 6 (bookings)

- Config: `MAX_TICKETS_PER_BOOKING` (1..1e6, default 100 000).
- inventory additions: `lockEvent` also returns `ticketPrice` (type `EventLock`); `takeSeats` (UPDATE … seats − n WHERE not deleted AND seats ≥ n → boolean); `returnSeats` (increment, no deleted filter).
- bookings module: `bookings.rules` (pure `assertCanBook`, `assertCanCancel`, `isCancellable`; errors BOOKING_NOT_FOUND, NOT_BOOKING_OWNER, BOOKING_ALREADY_CANCELLED, INSUFFICIENT_SEATS), `bookings.repository` (create with event summary, `listForUser` bookedAt DESC then id, `findEventId`, `lockBooking` via `$queryRaw … FOR UPDATE`, `markCancelled` = conditional update → null when not confirmed), `bookings.service` (book: lock → now → rules → takeSeats → insert with locked price; cancel: findEventId → lock event → lock booking → now → rules → markCancelled → returnSeats; listMine), `bookings.mapper` (`toBookingDto(booking, now)`: price strings, cancellable, event summary with removed), `bookings.routes` mounted at `/api` (`authenticate` + `requireCsrf` on book/cancel; book also `requireRole('user')` since the AMB-18 revision; ownership checked in the service on locked rows).
- `app.ts`: one `inventoryRepository` shared by the inventory and bookings services.
- Test helpers: `forgedSessionToken` (auth.ts), `capacityOf` (events.ts).

## Developer decisions after Phase 7 (2026-12-11)

- **AMB-18 revised: admins cannot book.** API 403 `FORBIDDEN` (role check before validation); UI hides Book and My Bookings for admins (`RequireCustomer` sends `/bookings` to `/admin`; details page offers Edit event). Commits `325057b`…`c9df5d2`.
- **Partial cancellation: not adopted** (superseded 2026-12-13 by ADR-027 at the developer's request). Cancellation stays whole-booking, as the assignment specifies ("marks the booking as cancelled … cannot be cancelled twice"). Customers who may cancel some tickets later can make separate bookings.
- **Ticket categories (Silver, Gold…): future enhancement (ISS-14), not built.** The assignment defines one price and one seat count per event.

## Phase 5 developer decisions (2026-12-11)

- No pagination or client sorting (AMB-20 kept): list/search return all matches ordered by startsAt, name, id; plain `{ data: Event[] }`.
- ADR-004 kept: no `total_seats` column / `totalSeats` field; "total seats" = available + Σ confirmed tickets; add-seats raises both by N (tested).
- No `GET /api/events/:id` now; add in Phase 7 only if a page needs it.

## Implemented in Phase 5 (events, inventory)

- Config: `MAX_SEATS_PER_EVENT` (1..1e9, default 1e6).
- shared: `money/money.ts` (`moneySchema`: number or string, ≤ 2 decimals, 0..99999999.99 → exact "x.yy" string; `formatMoney`), `http/ids.ts` (`parseId` → resource 404 for non-UUIDs), `http/validation.ts` (+ `fieldError`, `requiredString`, `wholeNumber`), `db/errors.ts` (+ `isRecordNotFound` P2025), `db/transaction.ts` (`inTransaction`, maxWait 5 s, timeout 10 s), `errors/event-errors.ts` (`eventNotFound`, `eventStarted` shared by events/inventory/bookings).
- events module: schemas (create, partial update rejecting `seatsAvailable` and empty bodies, search with from ≤ to and min ≤ max), repository (create, listUpcoming, search with LIKE-wildcard escaping, findById, `updateIfEditable` = one conditional UPDATE, `softDelete` = conditional updateMany), service (future-start check on create/update, P2002 → 409 EVENT_CODE_TAKEN, P2025 diagnosed into 404/409 EVENT_STARTED), routes (all `authenticate`; writes `authenticate → requireCsrf → requireRole('admin')`), `toEventDto` (no deletedAt, price string).
- inventory module: `assertCanAddSeats` (pure: 404 missing/deleted, 409 started incl. start == now, 409 SEAT_LIMIT_EXCEEDED when available + confirmed + n > max), repository (`lockEvent` via `$queryRaw … FOR UPDATE`, `confirmedTickets`, atomic increment), service (one transaction: lock → count → rule → increment), router (gets `presentEvent` injected from `createApp`, so inventory does not import events).
- Test helpers: `tests/helpers/events.ts` (NOW, DAY, inFuture, createEvent, createConfirmedBooking).

## Implemented in Phase 4 (auth, users)

- Config (`config/env.ts`): JWT_SECRET, CSRF_SECRET (≥ 32, must differ), APP_ORIGIN (exact http(s) origin), COOKIE_SECURE (default true; false refused in production), BCRYPT_ROUNDS (4–15, default 12), AUTH_RATE_LIMIT_MAX (10/min), API_RATE_LIMIT_MAX (300/15 min). `parseConfig` shared helper.
- `createApp({ db, config, clock?, logger? })`; middleware order: helmet → API rate limit → origin check → json → cookie-parser → routes.
- auth module: `password-hasher` (bcryptjs, dummy-hash compare for unknown users), `session-token` (HS256 pinned, 1 h from injected clock, null on any invalid token), `csrf-token` (r.HMAC bound to jti, timingSafeEqual), `auth.service` (register always role user; P2002 → 409 EMAIL_TAKEN; login → 401 INVALID_CREDENTIALS identical for unknown email/wrong password), `auth.cookies`, `auth.middleware` (`createAuthMiddleware` → authenticate [reloads user from DB every request], requireCsrf, requireRole; caller stored in a WeakMap, read with `currentAuth(req)`), routes register/login/me/logout.
- users module: repository (explicit column selection; create/findByEmail/findById/update), `toUserDto` (no hash), `ensureAdmin` + `parseAdminSeedEnv`; CLI `src/scripts/seed-admin.ts` (`npm run seed:admin`, `seed:admin:prod`).
- shared: `clock/clock.ts` (Clock, systemClock), `http/validation.ts` (`parseInput` → 400 VALIDATION_ERROR with field details), `http/origin-check.ts`, `http/rate-limit.ts`, `db/errors.ts` (isUniqueViolation), `errors/csrfRejected()`.
- How later phases protect routes: `authenticate` → `requireCsrf` (POST/PUT/DELETE) → `requireRole('admin')` from `createAuthMiddleware` (already constructed in `createApp`; pass it to the new routers).
- Test helpers: `tests/helpers/app.ts` (createTestApp, testConfig, createSettableClock), `auth.ts` (createUser, loginAs → explicit Cookie + X-CSRF-Token headers), `cookies.ts` (setCookies), `http.ts` (expectError, detailFields).

## Implemented in Phase 3 (foundation)

- Backend: `createApp(deps)` (helmet, JSON 10 kb, no CORS) / `server.ts` (env load via `process.loadEnvFile`, graceful shutdown); `config/env.ts` (Zod: NODE_ENV, PORT, DATABASE_URL); `shared/errors/AppError`; `shared/http/error-handler` (envelope; INVALID_JSON, PAYLOAD_TOO_LARGE, ROUTE_NOT_FOUND, generic 500); `shared/db/prisma.ts` (createPrismaClient with PrismaPg); `shared/health` (`GET /api/health` → 200 / 503 SERVICE_UNAVAILABLE); `shared/logger`.
- Module folders auth/users/events/inventory/bookings and shared/clock, shared/money exist as empty placeholders (.gitkeep). ESLint `no-restricted-imports` regex enforces imports via other modules' `index.js` (verified with a temporary violation).
- Prisma: schema (users, events, bookings, 3 enums), migration `20261210182618_init` incl. hand-written CHECK constraints; partial indexes via preview feature `partialIndexes` (so Prisma won't drop them; drift check produced an empty migration). Generated client in `backend/src/generated/prisma` (gitignored, `postinstall` regenerates).
- Frontend: app shell (AppLayout, HomePage placeholder, NotFoundPage, ApiStatus indicator), `api/client.ts` (same-origin fetch, envelope → data / ApiError incl. NETWORK_ERROR, UNEXPECTED_RESPONSE), `routes.tsx` shared by browser and memory routers; Vite proxy `/api` → `API_PROXY_TARGET` (default http://localhost:3000), port 5173 strict.
- README: initial setup and scripts; initial `## My AI Usage` section.

## Tests (actual results, 2026-12-11, end of Phase 6)

- See the final Phase 6 report for the full run. Before the docs commit: backend **548/548** (33 files), every bookings and inventory file 100 % lines.
- Phase 6 TDD cycles (red commit → green commit): MAX_TICKETS config, booking/cancel rules (unit), book endpoint, My Bookings, cancel endpoint. Tests that passed on first run are labelled so in their commits: booking concurrency, cancellation concurrency, rollback/failure injection, booking authorization table, safeguard tests. Each concurrency/rollback file was shown to fail when the protection it covers was removed temporarily (ADR-003 table).
- Correction during GREEN, stated in the commit: the My Bookings past-event test kept a session that had expired after the clock moved 2 days; it now logs in again.
- Manual smoke (compiled build, NODE_ENV=production, test DB, then emptied): book 3 of 5 (59.97), 3 more → 409 "Only 2 seats…", string tickets 400, other user cancel 403, delete event, My Bookings shows removed: true and cancellable, booking the deleted event 404, owner cancel 200, second cancel 409, seats back to 5 on the hidden event.

## Tests (actual results, 2026-12-11, end of Phase 5)

- See the final Phase 5 report; summary of the backend run before the docs commit: **437/437 passing** (24 files). Event/inventory files ≥ 95 % lines.
- Phase 5 TDD cycles (red commit → green commit): MAX_SEATS config, money, create, list, search, update, delete, add-seats rule (unit), add-seats endpoint. Extra tests that passed at once are labelled so in their commits (lock race test, verified to fail without FOR UPDATE; table-driven authorization; coverage gap tests).
- Corrections during GREEN, stated in commits: list test codes 'A'/'B' violated the code CHECK (changed to ALPHA/BETA, constraint untouched); search '%' matched everything until wildcards were escaped; `27029bc` was committed with 1 failing test (seats-only update produced two details) and fixed in `a326480`.
- Manual smoke (compiled build, NODE_ENV=production, test DB, then truncated): create (code uppercased, +05:30 → UTC, "49.9" → "49.90"), duplicate 409, list, search, update, PUT seats 400, add-seats 120 → 150, user add-seats 403, delete 204, list empty, reuse deleted code 409.

## Tests (actual results, 2026-12-11, end of Phase 4)

- Backend: **207/207 passing** (14 files; unit 70, integration 137). Coverage: 99.06 % lines, 98.01 % branches; every file in modules/auth and modules/users 100 % lines and branches. Uncovered: `consoleLogger` body, error-handler default branch (both Phase 3). Seed CLI excluded from coverage (tested end to end in a child process).
- Frontend: 10/10 (unchanged in Phase 4). Typecheck, lint, Prettier, build pass in both packages; `npm audit` 0 vulnerabilities in both.
- Phase 4 TDD cycles (red commit → green commit): config, password hashing, session tokens, CSRF tokens, registration, login/cookies, me/logout, Origin check, CSRF/role middleware, rate limiting, admin seed. Test corrections made during GREEN are stated in the commit messages (rate-limit policy header).
- Manual smoke (compiled build, NODE_ENV=production, test DB): seed created then unchanged; register with role admin → user; cross-site register 403; login cookies with exact attributes; /me with cookie jar 200; logout expires both; 8th of the 10-per-minute credential requests → 429 after earlier ones.

## Tests at the end of Phase 3

- Backend: 45/45 passing — unit 15 (env 11, error handler 4), integration 30 (app/HTTP 7, schema & constraints 23). Coverage: 95.7 % lines, 90.5 % branches.
- Frontend: 10/10 passing (API client 7, app shell 3). Coverage: 97.6 % lines.
- Typecheck, lint, Prettier, production build: pass in both packages. `prisma migrate status`: up to date.
- Pre-commit verification (2026-12-11): Compose reads backend/.env (password fingerprint identical in .env, resolved config and running container; Compose refuses to start without it); all `.env*` except `.env.example` ignored; integration tests exit 1 for the dev DB, a `*_test_copy` DB and an empty TEST_DATABASE_URL; a fresh empty database built only from the migration has all 11 CHECK constraints, both partial indexes and RESTRICT FKs, and the full integration suite passes on it; `npm audit` 0 vulnerabilities (backend, frontend, incl. `--omit=dev`); lockfile pins effect 3.22.6; `npm ci --dry-run` confirms lockfiles match.
- Manual smoke: compiled server `/api/health` 200; invalid DATABASE_URL → exit 1 without echoing values; backend + Vite together → `/api/health` 200 through the proxy.
- TDD cycles run (RED confirmed before GREEN): env config; HTTP foundation; schema constraints (backend); API client; app shell (frontend). Each red/green commit was re-verified in a clean worktree of that commit.

## Live seat counts (developer request, 2026-12-11; ADR-022)

- Developer-approved technology: Server-Sent Events fed by PostgreSQL LISTEN/NOTIFY. Trigger `events_notify_seats` (migration `20261211114718_event_seats_notify`, applied to the dev database too); backend `modules/live` (feed, hub, stream registry, `GET /api/live/seats`); env `LIVE_MAX_STREAMS`, `LIVE_MAX_STREAMS_PER_USER`, `LIVE_STREAM_MAX_SECONDS`. Frontend `features/live` (store, provider, badge, change note) used by cards, details, booking dialog, admin table.
- Commits: `24473e3` backend red, `1ab650b` green, `9d94520` resilience tests (written after, disclosed), `0e2dced` frontend red, `540a6ae` green, `1451591` E2E + screenshots, `926abea` test fix (the resilience test had terminated listeners in other databases, including the dev API's; scoped to its own database).
- Known limits: new events are not pushed; snapshot-failure branch and heartbeat tick untested.

## Customer UI redesign (developer request, 2026-12-11; ADR-021)

- Decisions (developer): after-dark stage look; one lazy WebGL hero + CSS 3D elsewhere; full treatment on customer pages and auth, admin calm; Motion + Fontsource allowed. Dependencies: motion 15.0.2, three 0.187.0, @react-three/fiber 9.8.2, Fontsource (Big Shoulders Display, Instrument Sans, IBM Plex Mono).
- New behaviour (test-first, `42a1bec` red): event-type chips, ticket stepper, booking reference + barcode, details countdown, 3D fallback choice. Implementation `df7e23e`; screenshots `baa30a4` (the 375 px overflow check caught two real overflows, fixed before commit).
- Follow-ups (developer suggestions): "Confirmed" rubber stamp on My Bookings tickets (`9cf2899`); copy pass with one voice built on the product promises (live seats, price you see is the price you pay, cancel until doors open) and Gen Z punch lines (`0640ee7` red, `bb41bfb` green). Page headings, form labels, action buttons, validation/server messages and the admin tone kept.
- Bundle: initial JS 113.9 → 159.8 kB gzip, CSS 7.0 → 12.2 kB, fonts ≈ 95 kB; 3D chunk 244.5 kB gzip, only fetched with WebGL + ≥ 768 px + full motion. `TicketScene.tsx` excluded from unit coverage (no WebGL in jsdom).

## Generated event codes (developer request, 2026-12-11; ADR-020)

- Decisions (developer): the form has no code field; the server issues `EVT-000123` from sequence `event_code_seq` (nextval in the create transaction; gaps allowed); the API still accepts a client code (unique, 409 as before); `EVT-<digits>` reserved (400) except an update repeating its own code; the edit form shows the code read-only.
- Migration `20261211075149_event_code_sequence` (starts after existing `EVT-<digits>` codes; verified on a scratch DB). Applied to the test DB and, by an unintended default URL, to the dev DB (additive only; the dev server needs it anyway).
- Commits: `9c5861c` red (did not parse: unbalanced quote), `0969497` fix, `4e6b71f`; `04fb147` red, `7d9deaf`; `a5bc7cf` E2E + screenshots; `cc68938` extra 404 test; then docs.

## Venue enhancement (developer request, 2026-12-11; ADR-019)

- Decisions (developer): calendar date in **India (Asia/Kolkata)**; requests `venueId` or `newVenue {name, city}` (same transaction); responses `venue` (name) + `venueId` + `city`; **admins still cannot book** (the brief said otherwise; conflict raised and the committed AMB-18 revision kept).
- DB (migration `20261211071133_venues`): `venues` (name, city, is_active, is_predefined; 30 listed Indian venues; unique `(lower(name), lower(city))`; normalised-text CHECKs); `events.venue` → `events.venue_id` FK RESTRICT; `events_venue_day_key` UNIQUE (venue_id, (starts_at AT TIME ZONE 'Asia/Kolkata')::date) WHERE deleted_at IS NULL. Legacy free-text venues → added venues with city "Unspecified"; the migration refuses, before any change, if two active events would clash.
- Backend: `venues` module (`resolveForEvent`, `GET /api/venues?startsAt&excludeEventId`, admin only); events create/update in one transaction; P2002 mapped by index name (`violatedUniqueIndex`): code → `EVENT_CODE_TAKEN` (checked first), venue day → 409 `VENUE_UNAVAILABLE`.
- Frontend: `VenuePicker` (combobox; booked venues greyed out, not selectable; "Other – Add a new venue"); "Venue, City" everywhere.
- Commits: `9325237` red, `33fb81a`; `1b52f02` red, `34b5576`; `e967d2c` red, `ca9d84f`; `a14e192` E2E + screenshots; then the docs commits.

## Implemented in Phase 8 (hardening, 2026-12-11)

- ISS-05: `createPrismaClient(url, {poolMax, poolTimeoutMs, lockTimeoutMs, statementTimeoutMs})`; `isDatabaseBusy` (P2028, 55P03, 57014, pool timeout) → 503 (ADR-016).
- ISS-06: `TRUST_PROXY` (ADR-017). ISS-07: Markdown check at the repository root.
- Request ids (`X-Request-Id`, kept if well formed, else UUID) and JSON log lines with `requestId`; server.ts logs JSON; graceful shutdown closes idle connections and forces the rest after 10 s (ADR-018).
- `scripts/export-claude-session.mjs`: copies a session transcript with literal redactions and refuses if a value remains or JSON breaks.
- Verified: compiled server with `NODE_ENV=production` (headers, logs, SIGTERM ~50 ms); missing secrets, `COOKIE_SECURE=false` and `TRUST_PROXY=true` each exit 1 naming only the variable; clean clone + `npm ci` everywhere; a fresh database from migrations only (no drift; 11 CHECK, 2 FK RESTRICT, 2 partial indexes); data survives a database container restart.
- Security review: bcrypt (12 rounds), HS256 pinned, user reloaded per request, registration cannot set a role, CSRF + Origin, Zod on all input, no raw SQL from input, helmet, no CORS, rate limits, generic 500/503 bodies, secrets only from env; transcript checked: no `.env` secret appears in it.
- README finalised; requirements matrix reviewed (all Done except PRC-09/10 pending, PRC-12 N/A).

## Tests (actual results, 2026-12-11, after live seat counts, clean clone of `926abea` + fresh migrated database)

- Backend: 735 passed (unit 213, integration 522; 48 files); coverage 98.67 % lines / 95.26 % branches.
- Frontend: 168 passed (16 files); coverage 99.04 % lines / 94.76 % branches. Main JS 161.6 kB gzip.
- Auth pages (`81aa74b` red, `80e316f` green): login and register pass their own `AuthPitch` (eyebrow + large headline) to `AuthCard` instead of repeating the home pitch; side panel is headline + the original StillTickets stack (`fbca34d`, green next). Frontend now 170 tests, 99.04 % lines; Playwright 15/15.
- Playwright: 15 passed in two consecutive clean runs; one earlier clean run reported 1 failed / 1 passed (screenshots project, 5.5 min) and its error output was not kept, so the cause is unknown.
- Typecheck, lint, Prettier, builds pass; no migration drift; `npm audit` 0 (also `--omit=dev`).

## Tests (actual results, 2026-12-11, after the redesign, clean clone of `baa30a4` + fresh migrated database)

- Backend: 703 passed (unchanged code); coverage 99.45 % lines / 97.47 % branches.
- Frontend: 150 passed (15 files); coverage 98.89 % lines / 94.78 % branches.
- Playwright: 14 passed. Typecheck, lint, Prettier, builds pass; no migration drift; `npm audit` 0 (also `--omit=dev`).

## Tests (actual results, 2026-12-11, after generated codes, clean clone of `cc68938` + fresh migrated database)

- Backend: 703 passed (unit 196, integration 507; 43 files); coverage 99.45 % lines / 97.47 % branches.
- Frontend: 126 passed (11 files); coverage 98.84 % lines / 94.46 % branches.
- Playwright: 14 passed. Typecheck, lint, Prettier, builds pass in both packages; no migration drift; `npm audit` 0 (also `--omit=dev`).

## Tests (actual results, 2026-12-11, after the venue enhancement, clean clone of `a14e192` + fresh migrated database)

- Backend: 675 passed (unit 183, integration 492; 41 files); coverage 99.43 % lines / 97.71 % branches.
- Frontend: 125 passed (11 files); coverage 98.85 % lines / 94.33 % branches.
- Playwright: 14 passed. Typecheck, lint, Prettier, builds pass in both packages; Markdown check passes; no migration drift.
- `npm audit` (and `--omit=dev`): 0 vulnerabilities in backend, frontend and root.

## Tests (actual results, 2026-12-11, end of Phase 8, clean clone + fresh migrated database)

- Backend: 609 passed (unit 173, integration 436; 38 files); coverage 99.36 % lines / 97.29 % branches.
- Frontend: 115 passed (11 files); coverage 98.68 % lines / 94.27 % branches.
- Playwright: 13 passed. Typecheck, lint, Prettier, builds: pass in both packages; Markdown check passes.
- `npm audit` (and `--omit=dev`): 0 vulnerabilities in backend, frontend and root.

## Implemented in Phase 7 (frontend)

- Backend: `GET /api/events/:id` (`events.service.get`, route after `/search`), 7 integration tests.
- Structure: see `architecture.md` §8 "As implemented". Routes: `/login`, `/register` (GuestOnly); `/` events, `/events/:id`, `/bookings` (RequireAuth); `/admin`, `/admin/events/new`, `/admin/events/:id/edit` (RequireAdmin); `*` not found.
- API client: CSRF header from `tb_csrf` on POST/PUT/DELETE (ISS-03); `onSessionExpired` → AuthProvider switches to anonymous with "Your session has expired. Please log in again."
- Decisions made in Phase 7 (routine, within the approved architecture): currency INR via `VITE_CURRENCY`; event filters stored in the URL; date filters are inclusive local days converted to ISO (AMB-10); the edit form sends only changed fields and has no seats field (AMB-12); the booking total in the dialog is an estimate, the confirmation shows the server's stored prices; dashboard data comes from `GET /api/events` (upcoming, non-deleted only); E2E run against the `_test` database.
- Fixed during Phase 7 (found by the 375 px E2E check): the admin table's visually hidden header label (absolute) escaped its non-positioned scroll container and widened the page; the table also adapts below `lg`/`sm`.
- Test helpers: `src/test/{fixtures.ts,render.tsx,api-mocks.ts,deferred.ts}`; page tests mock `api/*` with `vi.mock` and fix the clock with `vi.useFakeTimers({ toFake: ['Date'] })`; `e2e/support.ts` (API clients with their own cookie jar and CSRF header, event seeding, UI login).
- Frontend gate used before each green commit: `tsc -b && eslint . && prettier --check . && vitest run`.

## Tests (actual results, 2026-12-11, end of Phase 7)

- Backend: **555/555** (34 files); coverage 99.52 % lines, 98.04 % branches; `GET /api/events/:id` 7/7.
- Frontend unit/component: **112/112** (11 files); coverage 98.09 % lines, 93.88 % branches. Low files: `api/health.ts` 0 % (mocked in all page tests; exercised by E2E), `auth/auth-context.ts` 57 % (the "useAuth outside provider" guard).
- Playwright: **13/13** — 3 responsive (375/768/1280 px, no sideways scroll on 7 pages), 3 customer journeys, 2 admin (UI + API 403; create/edit/add seats/delete → "Event removed" booking still cancellable), 4 CSRF (valid; missing and forged/other-session token → 403 shown in the dialog, seats unchanged; reload re-issues the token; foreign Origin → 403), 1 ownership (another user's cancel → 403 NOT_BOOKING_OWNER, booking unchanged).
- Typecheck, lint, Prettier and production build pass in both packages; `npm audit` 0 vulnerabilities in both (also `--omit=dev`); migrations up to date.
- TDD cycles (red → green): CSRF/session expiry, endpoints/formatting/rules, auth/guards/shell, event discovery, booking dialog/details, My Bookings/cancel, admin, E2E (red on the 375 px overflow) → layout fix. Test corrections during GREEN are stated in the commits (loading-state races fixed with a deferred response; ambiguous `role=status` queries; E2E cookie tampering moved after page load).

## Issue tracker (reviewed 2026-12-11, after Phase 6; updated at the end of Phases 7 and 8)

Statuses: **Open** = to be done in the named phase; **Deferred** = consciously postponed to the named phase; **Accepted** = permanent limitation, documented, no work planned; **Closed** = done and verified. Deferred items are not resolved until their phase closes them.

### Open

None. (ISS-16 was closed after the venue enhancement; see Closed.)

### V2 (Phase 11) accepted limitations

| ID     | Limitation                                                                                                                               | Why accepted                                                                                                                                                            |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ISS-19 | Email addresses are not verified; someone could register with another person's address and trigger emails to it.                         | Pre-existing (registration has no verification); volume is bounded by rate limits and the active-entry limit.                                                           |
| ISS-20 | One customer per event at a time, up to 30 minutes each, so a large release reaches the waitlist slowly.                                 | Approved design (AMB-29); keeps the queue fair and simple without reservations.                                                                                         |
| ISS-21 | The outbox and attempt history grow without a retention policy.                                                                          | Small volumes; attempts cascade with their row, so a purge job can be added later.                                                                                      |
| ISS-22 | The worker shares the API's database pool and runs in the API process; timing is accurate to the poll interval.                          | Approved deployment model (decision 4); one connection per tick; can move to its own process later.                                                                     |
| ISS-23 | Analytics is computed live on every request, and the event table is not paginated.                                                       | Measured: ≤ 30 ms per block at 600 000 bookings for typical ranges; worst case 180 ms when 1 500 events are listed. No cache or materialized view needed yet (ADR-026). |
| ISS-24 | With `EMAIL_PROVIDER=log`, "availability emails sent" counts emails recorded as sent that never left the machine.                        | Development setting only; production requires `resend`. Stated in api-design 7d and AMB-40.                                                                             |
| ISS-25 | The "your turn" alert and live My Waitlist work only while the app is open; the email is still the notice that reaches a closed browser. | By design (ADR-028): the alert adds to the email.                                                                                                                       |
| ISS-26 | Each waitlist change makes every stream waiting on that event reload its own list (one query each, coalesced per stream).                | Fine at kata scale; a very long waitlist on one event would mean many small queries per change.                                                                         |

### Deferred

None. (ISS-05…07 were closed in Phase 8; see Closed.)

### Accepted (no work planned)

| ID     | Limitation                                                                                                                                                                                                      | Why accepted                                                                                                                                                                                                                 |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ISS-08 | Logout clears both cookies but does not revoke the JWT server-side. **A token copied before logout remains valid until it expires (at most 1 h).**                                                              | Approved ADR-007 behaviour: stateless sessions, no denylist or token version. HttpOnly stops scripts from reading the token; the short lifetime bounds the risk.                                                             |
| ISS-09 | Rate-limit counters (`express-rate-limit` memory store) are per process and reset on restart. **With several instances, each keeps its own counters, so the effective limit multiplies by the instance count.** | Correct for the single-instance assessment deployment. A multi-instance deployment would need a shared store (e.g. Redis), which is out of scope.                                                                            |
| ISS-10 | No pagination or client-chosen sorting on list/search.                                                                                                                                                          | AMB-20, confirmed by the developer in Phase 5.                                                                                                                                                                               |
| ISS-14 | No ticket categories (e.g. Silver/Gold with their own price and seats). **Future enhancement**, developer decision 2026-12-11.                                                                                  | Outside the assignment (one price and one seat count per event). Would need a ticket-type table, per-type seats and locking, and changes to booking, add-seats, search and the UI; to be planned as its own phase if wanted. |
| ISS-17 | No endpoint or UI to rename, deactivate or merge venues (`is_active` exists; changing it is a database operation).                                                                                              | Not requested; the brief asked for listing, choosing and adding venues.                                                                                                                                                      |
| ISS-18 | Venue duplicates are detected ignoring case and spacing only, not spelling variants ("MA Chidambaram" vs "M. A. Chidambaram").                                                                                  | Exact normalised matching is predictable and enforced by a unique index; fuzzy matching needs human review.                                                                                                                  |
| ISS-15 | One currency per deployment (`VITE_CURRENCY`, default INR); prices are stored without a currency code.                                                                                                          | Sufficient for the assignment; multi-currency would need a currency column and conversion rules.                                                                                                                             |

### Closed

| ID     | Issue                                                                                              | Closed by                                                                                                                                                                                                                                         |
| ------ | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ISS-11 | FR-AUTH-03/04 per-route 401/403 tests.                                                             | Phases 5–6: table-driven tests for every event and booking route.                                                                                                                                                                                 |
| ISS-12 | Booking a deleted event → 404; bookings of deleted events stay listed (backend part of FR-EVT-06). | Phase 6 (tests passing). The UI label is ISS-02.                                                                                                                                                                                                  |
| ISS-13 | `returnSeats` was added in `5e1a577` before anything used it.                                      | Confirmed 2026-12-11: its only production use is the cancellation transaction (`bookings.service.ts`, after the conditional cancel). No change needed.                                                                                            |
| ISS-01 | Booking, My Bookings and cancellation screens.                                                     | Phase 7: `BookingDialog`, `EventDetailsPage`, `MyBookingsPage`, `CancelDialog`; RTL tests and E2E journeys.                                                                                                                                       |
| ISS-02 | "Event removed" label on My Bookings.                                                              | Phase 7: from `event.removed`; Cancel driven only by `cancellable`. RTL test and E2E (admin deletes → customer sees the label and can still cancel).                                                                                              |
| ISS-03 | CSRF token in the SPA (mandatory).                                                                 | Phase 7: client sends `X-CSRF-Token`; unit tests (missing → no header and 403 surfaced, invalid → 403 surfaced, valid → sent) and real-browser E2E (valid, missing, forged, other session's token, foreign Origin; state unchanged on rejection). |
| ISS-04 | `GET /api/events/:id`.                                                                             | Phase 7 (`3984ea1`, `c13fb61`): needed by the details page for direct links and reloads; 7 integration tests.                                                                                                                                     |

| ISS-16 | The dev database had two active events at "Wankhede Stadium" on 2026-12-20 (India date), so the venue migration refused to run there. | Developer decision 2026-12-11: the older event (EC-12, created first; its 2 bookings stay, shown as "Event removed") was soft-deleted, then `npm run db:migrate:deploy` applied `20261211071133_venues`. Verified: migrate status up to date, dev API health 200, admin `GET /api/events` and `GET /api/venues` 200. |
| ISS-05 | Pool contention → unexplained 500. | Phase 8 (`78704e8` red, `958aff4`): bounded pool wait, `lock_timeout`, `statement_timeout` (configurable `DB_*`); busy → 503 `SERVICE_UNAVAILABLE` + `Retry-After: 1`; integration tests on PostgreSQL show rollback (no booking, seats unchanged) and success after the lock is released (ADR-016). |
| ISS-06 | Shared rate-limit counter behind a proxy. | Phase 8 (`af6674d` red, `99539b2`): `TRUST_PROXY` (hop count or named addresses/subnets; empty = trust nobody; `true`/catch-alls refused at startup); tests with spoofed `X-Forwarded-For` (ADR-017). |
| ISS-07 | Unformatted Markdown. | Phase 8 (`f14b758`, `c995219`): root `npm run format:docs` / `format:docs:check` (Prettier 3.10.2); formatting-only diff verified. |

## Known Issues / notes

- Commit `7a2de8e` on its own fails the backend typecheck (the test helper `silentLogger` lacked `info()`); completed by `0444156` without rewriting history.
- `src/shared/logger.ts` lines 29–30 (the default stderr writer) are not covered by tests; logs are verified manually on the compiled server.

- Playwright (`frontend`, `npm run test:e2e`) and the backend integration tests both use the `_test` database; run them one after the other, not at the same time. E2E needs ports 3100 and 4173 free.
- Port 5173 is currently used by another local project of the developer; our Vite config uses `strictPort`, so `npm run dev` fails clearly while that runs (use `npx vite --port 5174` temporarily; same-origin proxy is unaffected).
- `partialIndexes` is a Prisma preview feature (documented in schema.prisma).
- One test expectation was corrected during GREEN: a 31-char event code is rejected by the varchar(30) length (SQLSTATE 22001) before the CHECK (commit `fcea514`).
- Phase 3 commits were created after review, in the order the work happened, with current timestamps (not backdated); Prettier formatting is folded into each file's first commit.

## Latest Git Commit

Phase 14: `f0eabe2` (plan) … `07d280a`, then `docs: record Phase 14` (see `git log`). Nothing pushed.

Phase 13: `99837f1` (planning docs) … `7094674`, `e243565` (docs), `82c360a` (chart/sorting tests), then the verification-results commit (see `git log`). Nothing pushed.
Phase 11: `5a53f84` (planning docs) … `9e80a8a`; review follow-up `8e2f619`, `b1d643a`, `ef99f12`, then `docs: record the Phase 11 review follow-up` (see `git log`). Nothing pushed.
Phase 8: `78704e8` … the final `docs: record Phase 8 status` commit (see `git log`); decisions after Phase 7: `325057b`…`e06d221`.
Phase 7 starts at `fcaf0b6` (issue tracker) and ends with `docs: record Phase 7 frontend status` (see `git log`).
Phase 6 starts at `4a86d7c` and ends with `docs: record Phase 6 booking status` (see `git log`).
Phase 5: `6fb4c1e`…`45666cb`.
Phase 4 ends with `docs: document authentication and record Phase 4 status` (see `git log`); Phase 4 starts at `87d4203`. Phase 3: `d212cee`…`6910a4f`. Phase 2: `b036852`.

## AI session preservation

Claude Code transcripts: `~/.claude/projects/<encoded-dir>/<session-id>.jsonl`; current session `~/.claude/projects/<encoded-home-dir>/33a0636d-ce1d-4ab1-b790-5f070fc27382.jsonl`. After the session ends: `node scripts/export-claude-session.mjs <session>.jsonl prompts/sessions --redact "<email>=<redacted-email>" --redact "<username>=<user>"` (trial run passed). Only Claude Code was used; no ChatGPT history exists for this project (developer, 2026-12-11).

## Next Recommended Task (updated at submission, 2026-12-13)

1. After this session ends: re-run the export into `prompts/sessions/` (command in `prompts/README.md`, redaction values given on the command line only), check it, commit, push.
2. Submit the GitHub link. Optional: the one-line note in My AI Usage about GitHub showing @ai (Andrey Sitnik) because of the required `AI@users.noreply.github.com` trailer (offered, not decided).
3. The free Render database expires after 30 days: re-register the demo customers then.
