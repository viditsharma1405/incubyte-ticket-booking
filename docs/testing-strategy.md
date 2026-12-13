# Testing Strategy

**Phase:** 2. Status: **reviewed and approved by the developer (2026-12-10)**.
Tools (from `CLAUDE.md`): Vitest, Supertest, React Testing Library, Playwright.

---

## 1. TDD workflow

Every business feature follows RED → GREEN → REFACTOR, visible in Git:

| Step     | What happens                                                                                                          | Commit                                                        |
| -------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| RED      | Write one focused failing test; **run it and confirm it fails for the expected reason** (not a typo or import error). | `test: <behaviour> (red)`                                     |
| GREEN    | Minimum code to pass; run the module's tests.                                                                         | `feat: <behaviour>`                                           |
| REFACTOR | Improve names/structure with tests green; run the full backend suite.                                                 | `refactor: <what>` (only when there is something to refactor) |

- Small cycles: one behaviour (one acceptance criterion or edge case) per cycle, not one endpoint per cycle.
- RED commits contain failing tests by design. That's acceptable on the working branch and is what the assessment asks to see. `main` is only expected to be green at GREEN/REFACTOR commits.
- Commit messages say which edge case or requirement they cover where useful (e.g. `test: reject booking when tickets exceed seats (EC-BKG-06) (red)`).
- Test output is never claimed without running it. Phase reports quote actual runner output.
- AI-assisted commits carry the approved trailer (AMB-17) with `--cleanup=verbatim`.

## 2. Test levels

```
            ┌────────────┐  Playwright E2E: 5–8 critical user journeys
            ├────────────┤  React Testing Library: components, pages, hooks (API mocked)
        ┌───┴────────────┴───┐  API integration: Supertest → Express → Prisma → real PostgreSQL
    ┌───┴────────────────────┴───┐  Unit: pure rules, validation schemas, mappers, money, token, config
```

| Level                 | Scope                                                                                           | Database                         | Speed           | Main purpose                                               |
| --------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------- | --------------- | ---------------------------------------------------------- |
| Unit (backend)        | `*.rules.ts`, Zod schemas, mappers, money, token service, config parsing, error mapping         | none                             | ms              | Business decisions with an injected clock; boundary values |
| Integration (backend) | HTTP endpoints end to end, repositories, transactions, constraints, concurrency                 | real PostgreSQL test DB          | ~10–100 ms each | Contract, status codes, persisted state, invariants        |
| Component (frontend)  | Forms, event card (Book disabled rules), bookings list (Cancel rules), admin forms, auth guards | API client mocked with `vi.mock` | ms              | UI behaviour and states                                    |
| E2E                   | Real browser, real backend, real DB                                                             | dedicated E2E DB                 | seconds         | Critical journeys + responsive screenshots                 |

**Most backend business behaviour is tested at the integration level against real PostgreSQL** (ADR-010). Mocking Prisma would test the mocks, and the most important guarantees (unique constraints, row locks, rollbacks, CHECKs) exist only in the real database. Pure rules still get fast unit tests so that boundary conditions (exactly now, exactly the seats left) are cheap to cover exhaustively.

## 3. Backend test architecture

### 3.1 Test database

- Separate database `ticket_booking_test` on the same Docker PostgreSQL. `DATABASE_URL` comes from `.env.test`; **tests refuse to run if the URL's database name doesn't end in `_test`** (guards against wiping a dev DB).
- Schema applied with `prisma migrate deploy` in Vitest `globalSetup` — the same migrations as production, so constraints are tested for real.
- Isolation: `TRUNCATE bookings, events, users RESTART IDENTITY CASCADE` in `beforeEach` for integration files.
- Integration test files run **sequentially** (`fileParallelism: false` for the integration project) because they share one database. Unit tests run in parallel.

### 3.2 Helpers

- `createTestApp({ now })` → `createApp` with the test Prisma client, a controllable clock, and lenient rate limits.
- Factories: `createUser`, `createAdmin`, `createEvent({ startsAt, seats, price, deleted })`, `createBooking`. Factories write **directly through Prisma**, so tests can set up states the API forbids (past events, deleted events, cancelled bookings).
- `loginAs(user)` → logs in through the real `POST /api/auth/login`, parses `Set-Cookie`, and returns ready-made headers `{ Cookie: 'tb_session=…; tb_csrf=…', 'X-CSRF-Token': … }`. Headers are set explicitly rather than relying on a Supertest cookie jar, because jars don't send `Secure` cookies over the plain-HTTP test connection.
- `FixedClock` / `SettableClock` for deterministic "now".
- Assertion helpers: `expectError(res, status, code)`, `expectSeats(eventId, n)`, `expectBookingCount(n)`.

### 3.3 "State unchanged" assertions

Every rejected mutation test asserts the response **and** the database: seats identical, booking count identical, booking status identical. This is the assignment's "seats available must not change" made executable.

### 3.4 Concurrency tests (Phase 6)

- Fire N requests at once with `Promise.all` against the same app instance. Node handles them concurrently, and Prisma's pool (≥ 5 connections) sends them to PostgreSQL in parallel.
- Cases:
  - 20 × 1 ticket on a 10-seat event → exactly 10 × 201 and 10 × 409, seats 0, never negative;
  - 2 users for the last seat → one 201, one 409;
  - the same booking cancelled 5 times concurrently → one 200, four 409, seats restored exactly once;
  - cancel racing with a soft delete of its event → cancel still succeeds (if before start), seats restored to the hidden event;
  - booking racing with a soft delete → either the booking commits first (201, then delete) or gets 404; never a booking on an already-deleted event;
  - booking + add-seats interleaved;
  - conservation invariant (`seats_available + Σ confirmed tickets` changes only by add-seats) after a mixed run.
- Repeated in a loop (e.g. 5 iterations) to catch flaky races; any failure is a real bug.
- To prove the test can detect overselling, the RED step runs it against a deliberately non-locking read-check-write implementation before the lock is added.
- Safeguard tests: the conditional decrement / conditional cancel are tested directly at repository level (0 rows affected → error and rollback), since under the lock that path can't be reached through the API.

### 3.5 Time

- The app clock is injected; rule tests use exact boundaries: `startsAt = now` (not bookable), `now − 1 ms`, `now + 1 ms`.
- Integration tests create "future" events relative to the fixed clock, not the wall clock, so tests don't depend on today's date.

### 3.6 Security tests

Table-driven:

- every protected route × {no session cookie, malformed JWT, wrong signature, expired, `alg: none`, session of a deleted user} → 401 (EC-MW-01…05, 07);
- every state-changing authenticated route × {no `X-CSRF-Token`, header ≠ cookie, token signed for another session's `jti`, token with bad signature, foreign `Origin`} → 403 `CSRF_REJECTED`, state unchanged (EC-MW-09, EC-MW-10);
- register/login/logout × foreign `Origin` → 403; no `Origin` (curl) → allowed;
- login response: no token in the body; `tb_session` is `HttpOnly; Secure; SameSite=Strict; Path=/api`; `tb_csrf` is `Secure; SameSite=Strict`;
- logout clears both cookies;
- every admin route × user session → 403 `FORBIDDEN`;
- startup refuses `COOKIE_SECURE=false` with `NODE_ENV=production`, missing/short `JWT_SECRET`/`CSRF_SECRET`, and limits above their ceilings;
- production error handler hides stack; rate limiter → 429.

### 3.7 Defensive limits and constraints

- `tickets = MAX_TICKETS_PER_BOOKING` accepted (if seats allow), `+1` → 400; add-seats reaching exactly `MAX_SEATS_PER_EVENT` capacity → 200, `+1` → 409 `SEAT_LIMIT_EXCEEDED`; capacity counts confirmed tickets (cancel after add-seats never exceeds the limit).
- Largest price × largest ticket count stores without numeric overflow (`numeric(16,2)`).
- Direct inserts violating each CHECK (tickets 0 or > 1 000 000, seats < 0 or > 1 000 000 000, wrong total, cancelled without `cancelled_at`, lowercase code/email) are rejected by PostgreSQL.

### 3.8 Waitlist, outbox and worker (V2 Phase 11)

- **Driven directly.** Integration tests call `worker.tick()` with a settable clock and a fake `EmailSender` (records calls; can fail with a chosen status or error). No timers, no real provider: the Resend adapter is unit-tested against a stubbed SDK client.
- **Admins.** Admins ahead of customers are skipped; only customers are notified; no admin entry ever gets an outbox row (checked over the whole table); admins still get 403 on booking.
- **Concurrency on real PostgreSQL.** Parallel joins; cancellations, add-seats and worker ticks in parallel (never two `notified` per event); join during cancellation; two workers on one wake-up; booking racing expiry.
- **Inventory untouched.** Every notify/expire/close test asserts `seats_available` before and after.
- **Delivery.** Success, retryable, permanent, attempt limit, lease recovery, `skipped` reasons, and a failing sender during booking, cancellation and add-seats.

### 3.9 Admin analytics (V2 Phase 13)

- **Hand-calculated fixtures.** Bookings are inserted directly with exact `booked_at`/`cancelled_at` instants (including 18:29:59.999 and 18:30 UTC, the IST midnight) and exact prices; each expected figure is worked out by hand in the test.
- **Real PostgreSQL**, the same database as the other integration tests; the clock is fixed so the default range is deterministic.
- **Read-only.** A test snapshots every business table before and after a series of analytics calls and compares them.
- **Authorization.** 401 / 403 / 200 on all four endpoints.
- **Query plans.** The repository's SQL was run under `EXPLAIN ANALYZE` on a generated dataset (600 000 bookings) before choosing indexes; results in `database-design.md` 8b. Not an automated test.
- **Frontend.** `analytics.test.tsx` (RTL, API module mocked): access, identical filters for every section, cards, table sorting, waitlist, chart series and table view, granularity, filters in the URL, loading/empty/error states. Pure helpers: `format.test.ts`, `axis.test.ts`.
- **E2E.** `analytics.spec.ts`: an admin's journey through the filters and granularities to an empty range; a customer gets no link, a 403 page and 403 from the API.

### 3.10 Partial cancellation and live waitlist (Phase 14)

- Integration (PostgreSQL): partial-cancel API cases EC-PC-01…09; CHECKs and backfill in `database-schema.test.ts`; parallel partial cancels (EC-PC-07); analytics fixture with a partial cancellation (EC-PC-11); live stream waitlist frames EC-LW-01…05 with a real trigger and LISTEN connection.
- Unit: rules for the requested count; frame parsing in the frontend store.
- Component: cancel dialog count picker; My Waitlist from live frames; the alert (show, dismiss, disappear, admin none).
- E2E: cancel part of a booking in My Bookings; two browsers — a customer on the waitlist sees the alert and My Waitlist change without reloading when another customer cancels.

## 4. Frontend test architecture

- Vitest + jsdom + React Testing Library + `@testing-library/user-event`.
- Tests query by role/label (doubles as an accessibility check, NFR-14).
- API client mocked per test with `vi.mock`. MSW is not added unless the mocks become repetitive (YAGNI).
- API client unit tests: sends `X-CSRF-Token` from `tb_csrf` on POST/PUT/DELETE and not on GET; never stores a token; 401 → auth state cleared.
- `AuthProvider`: calls `/api/auth/me` on load; logout calls the API.
- Time-dependent UI (Book disabled when started) uses `vi.useFakeTimers()` / injected `now`.
- Each page tests loading, empty, error and success states.

## 5. E2E (Playwright) — Phase 8

Journeys (same-origin via the Vite proxy, real cookies): register → login → reload page stays logged in → browse → book → see in My Bookings → cancel; logout → protected pages redirect to login; search/filter; sold-out disables Book; admin create → edit → add seats → delete (booking stays confirmed, shows "Event removed", can still be cancelled); non-admin blocked from admin UI. Viewports 375 / 768 / 1280 for responsiveness and README screenshots.

## 6. Coverage and reporting

- Vitest coverage (v8). Targets: backend `src/modules/**` and `src/shared/**` ≥ 90 % lines and branches; frontend ≥ 80 % lines. Coverage is a check that the tests are complete, not a goal by itself; untested lines are reviewed, not padded.
- Test report for submission (PRC-08): Vitest JSON/HTML report + coverage summary for backend and frontend, Playwright HTML report, and a summary table in the README with the actual numbers from the final run.

## 7. Commands (to be created in Phase 3)

| Command                                  | Runs               |
| ---------------------------------------- | ------------------ |
| `npm test` (backend)                     | unit + integration |
| `npm run test:unit` / `test:integration` | one level          |
| `npm run test:coverage`                  | with coverage      |
| `npm test` (frontend)                    | component tests    |
| `npm run test:e2e`                       | Playwright         |

## 8. Mapping to requirements

Every row of the traceability matrix in `docs/requirements.md` names its planned test level (U/I/C/E/M). Each implementation phase updates the matrix **Status** column only after the tests have been run and pass.
