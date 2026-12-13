# Engineering Decision Log (ADRs)

Format: Context → Decision → Alternatives → Consequences. Superseded decisions are kept and marked, never deleted.

Status: **all ADRs Accepted** — Phase 2 reviewed and approved by the developer on 2026-12-10. Later changes must be recorded as new ADRs that supersede these.

| ADR | Title                                                                            | Status   |
| --- | -------------------------------------------------------------------------------- | -------- |
| 001 | Modular monolith with layered modules                                            | Accepted |
| 002 | Stack: Express 5, Prisma, PostgreSQL in Docker on 5433, Zod, Vite                | Accepted |
| 003 | Event row lock + revalidation inside the transaction + conditional updates       | Accepted |
| 004 | Seats as a counter on the event row                                              | Accepted |
| 005 | Price snapshot and exact money handling                                          | Accepted |
| 006 | Soft delete: codes reserved permanently; bookings stay confirmed and cancellable | Accepted |
| 007 | JWT in HttpOnly, Secure, SameSite=Strict cookie (supersedes localStorage)        | Accepted |
| 008 | Admin provisioning by seed script                                                | Accepted |
| 009 | Response envelope; 409 for state conflicts                                       | Accepted |
| 010 | Test against real PostgreSQL; no ORM mocks; injectable clock                     | Accepted |
| 011 | Manual dependency injection via factories                                        | Accepted |
| 012 | Application clock is the source of "now"                                         | Accepted |
| 013 | Non-UUID path IDs return 404                                                     | Accepted |
| 014 | CSRF protection and same-origin deployment                                       | Accepted |
| 015 | Configurable defensive limits aligned with DB ceilings                           | Accepted |
| 023 | Transactional notification outbox, in-process worker, Resend (V2)                | Accepted |
| 024 | FIFO waitlist: one notification window per event, no reservation (V2)            | Accepted |
| 025 | Event reminders with an activation cutoff (V2, Phase 12)                         | Accepted |
| 026 | Admin analytics definitions and time bases (V2, Phase 13)                        | Accepted |

---

## ADR-001 Modular monolith with layered modules — Accepted

**Context.** Small domain, single team, strong consistency needs across events and bookings; `CLAUDE.md` forbids premature microservices.
**Decision.** One Express app; modules auth, users, events, inventory, bookings, shared; routes → controller → service → repository, plus pure rules. Public `index.ts` per module; deep imports blocked by ESLint; atomic cross-module work shares a transaction client.
**Alternatives.** Layer-first folders (scatters features); microservices (distributed transactions); NestJS (heavier, more framework concepts).
**Consequences.** Clear, enforced boundaries; one deployable; slight per-module boilerplate.

## ADR-002 Stack — Accepted

**Decision.** Express 5 (async errors reach the error handler natively), Prisma, Zod, Vite, PostgreSQL 16 in Docker Compose on host port 5433. Libraries: `jsonwebtoken`, `bcryptjs`, `helmet`, `cookie-parser`, `express-rate-limit`. No `cors` package (same origin, ADR-014). CSRF uses Node's built-in `crypto` (HMAC); no CSRF library (the well-known `csurf` is deprecated).
**Alternatives.** Express 4 + async wrappers; argon2 / native bcrypt (native builds can fail on reviewers' machines).
**Consequences.** Reviewers need only Node and Docker. Versions pinned in Phase 3.

## ADR-003 Event row lock + revalidation inside the transaction + conditional updates — Accepted

**Context.** No overselling; consistent price snapshot; cancellation must restore seats exactly once; all critical checks must hold at commit time.
**Decision.**

- **Booking:** BEGIN → `SELECT … FROM events … FOR UPDATE` → check deletion state, start time and seat availability on the locked row → `UPDATE events SET seats_available = seats_available − n WHERE id = $1 AND deleted_at IS NULL AND seats_available >= n` (must affect 1 row, else rollback + 409) → INSERT booking with the locked price → COMMIT.
- **Cancellation:** read the booking's `event_id` (no lock; it never changes) → BEGIN → lock event row → lock booking row (`FOR UPDATE`) → revalidate ownership, booking status, event deletion state (allowed, reported) and start time on the locked rows → `UPDATE bookings SET status = 'cancelled' … WHERE id = $1 AND status = 'confirmed'` (must affect 1 row) → increment seats → COMMIT.
- **Add seats:** BEGIN → lock event row → deletion/start/capacity checks → increment → COMMIT.
- Lock order is always event → booking. READ COMMITTED. CHECK constraints as the final layer.
  **Alternatives.**
- _Single conditional update only:_ correct, but rules move into SQL and the cause of a 0-row result needs a second query. Kept as the **safeguard** layer instead.
- _Ownership/status checks before the transaction (previous draft):_ gave the right result but relied on the conditional update for correctness; the revision puts every critical check on locked rows, which is easier to reason about and to review.
- _Optimistic version column + retry; SERIALIZABLE + retry; application mutex:_ rejected (retries, spurious conflicts, single-process only).
  **Consequences.** Three layers of protection (lock + revalidation, conditional updates, CHECK constraints). Bookings for the same event are serialised for a few milliseconds each. Raw SQL is limited to two parameterised `FOR UPDATE` queries.

**Implementation and verification (Phase 6, 2026-12-11).** Implemented as designed; no constraint or architecture change.

- _Where the code lives._ `bookings.service` opens every transaction with `inTransaction` (READ COMMITTED, `maxWait` 5 s, `timeout` 10 s) and passes `tx` to the inventory module, which owns every `seats_available` write: `lockEvent`, `takeSeats` (conditional decrement), `returnSeats`, `addSeats`. The bookings repository owns `lockBooking` and `markCancelled` (conditional cancel). The rules (`assertCanBook`, `assertCanCancel`) are pure functions over the locked rows.
- _Why a transaction alone is not enough._ Under READ COMMITTED, two transactions that both run a plain `SELECT seats_available` both see 10 seats, both pass the check, and both write. `FOR UPDATE` makes the second wait at the SELECT until the first commits, then re-reads the committed row. Where the row lock is not taken (a hypothetical future bug), PostgreSQL re-checks an `UPDATE … WHERE seats_available >= n` against the newest row version after waiting for the row, which is why the conditional update is still a real second layer.
- _Clock._ `now` is read _after_ the locks are acquired, because a request may wait behind another booking; the start-time check and `booked_at` / `cancelled_at` use that value.
- _Cancel._ The unlocked `SELECT event_id` happens before `BEGIN` (a booking's event never changes), so the event row can be locked first. Seats are returned only after the conditional `UPDATE … WHERE status = 'confirmed'` returned the row, in the same transaction.
- _Queries._ Booking: lock, conditional decrement, insert (returning the event summary). Cancel: event-id lookup, two locks, conditional update, increment. My bookings: one query served by `bookings_user_id_booked_at_idx`.
- _Connection pool._ `@prisma/adapter-pg` uses a `pg` pool (default 10 connections). Waiting transactions hold a connection while blocked on the row lock, so the pool and `maxWait` bound how many requests can queue on one event; a request that can't get a connection within 5 s fails with 500 and changes nothing. This is adequate for the assessment; a production deployment would size the pool for expected contention (Phase 8).
- _Evidence._ Concurrency tests over real HTTP and PostgreSQL, each repeated 5 times per run: Scenario A (10 seats, 2 × 7 → one 201), Scenario B (1 seat, 20 × 1 → one 201), 20 × 1 on 10 seats (exactly 10), mixed quantities, bookings racing add-seats and price changes, Scenario C (2 cancels → one 200, seats restored once), 10 cancels of one booking, a cancel racing bookings and a delete. Failure injection after earlier writes proves rollback of both operations.
- _What each layer catches_ (temporary code changes, not committed):

| Code removed                                       | Booking result                                                                                  | Cancellation result                                                                  |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Row lock(s) only                                   | No oversell; the loser gets the generic safeguard 409 instead of "Only 3 seats…" (1 test fails) | All pass: the conditional cancel still allows one success                            |
| Lock + conditional update                          | CHECK constraint stops negative seats, but losers get 500 instead of 409 (4 tests fail)         | Booking cancelled twice, seats returned twice (2 tests fail)                         |
| The transaction (`inTransaction` runs without one) | After an injected failure the seats stay taken and the booking stays inserted (seats 7, not 10) | After an injected failure the booking stays cancelled (`cancelled`, not `confirmed`) |

## ADR-004 Seats as a counter on the event row — Accepted

**Decision.** `events.seats_available integer`, CHECK `0..1 000 000 000`. No inventory table, no seat rows, no capacity column. Capacity (= available + confirmed tickets) is computed when needed (add-seats).
**Alternatives.** Per-seat rows (needed only for seat maps); separate inventory table (extra join and lock target); stored capacity column (redundant state that could drift).
**Consequences.** Simplest correct model. Inventory module owns the column; PUT can't modify it.
**Phase 5 confirmation (2026-12-11).** The Phase 5 prompt speaks of "total seats" and requires add-seats to raise total and available seats by N with `0 <= available <= total`. The developer chose to keep this ADR: _total seats_ is the computed capacity (available + confirmed tickets). Add-seats raises both by exactly N, and the invariant holds by construction, because available can't go below 0 (CHECK) and confirmed tickets are ≥ 0. No column and no `totalSeats` field were added; tests assert capacity before and after add-seats.

## ADR-005 Price snapshot and exact money handling — Accepted

**Decision.** `bookings.unit_price numeric(10,2)` and `total_price numeric(16,2)`, with CHECK `total_price = unit_price * tickets`. Arithmetic with `Prisma.Decimal`; money in JSON as two-decimal strings; input as number or numeric string with ≤ 2 decimals.
**Revision.** `total_price` widened from `numeric(12,2)` to `numeric(16,2)`: the maximum price (99 999 999.99) × the ticket ceiling (1 000 000) = 99 999 999 990 000.00 must fit. The earlier precision could overflow with the old 100 000-ticket bound.
**Alternatives.** Integer cents (exact but less readable API); JS `number` (inexact).
**Consequences.** Exact arithmetic end to end; historic bookings immune to price edits.

## ADR-006 Soft delete — Accepted

**Decision.**

1. `DELETE /api/events/:id` sets `deleted_at`. The event disappears from list/search and can't be booked, updated, given seats or deleted again (404).
2. **A deleted event's code stays reserved permanently**: the unique constraint covers all rows; a new event can't reuse it (409 `EVENT_CODE_TAKEN`).
3. **Deleting an event does not cancel its bookings.** They remain `confirmed`. Owners can cancel them before the event's start time, under the normal rules (owner only, once). Seats are restored to the hidden event, which keeps the conservation invariant true for every event.
4. My Bookings shows such bookings with `event.removed = true` ("Event removed").
   **Alternatives.** Partial unique index (code reuse, ambiguous history); blocking cancellation of removed events (users stuck with bookings for an event that won't happen); auto-cancel on delete (changes users' bookings without their action).
   **Consequences.** Uniform cancellation rules; history preserved; admins pick a new code if needed.

## ADR-007 JWT in an HttpOnly, Secure, SameSite=Strict cookie — Accepted

**Supersedes** the earlier draft that stored the token in `localStorage`.
**Context.** The assessment requires token-based authentication (e.g. JWT). The developer required that the JWT not be stored in `localStorage`.
**Decision.**

- Login issues an HS256 JWT (`sub`, `role`, `jti`, `exp` 1 h; algorithm pinned on verify; `JWT_SECRET` ≥ 32 chars) **only** as cookie `tb_session`: `HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=3600`. The token is never in a response body.
- `authenticate` reads the cookie, verifies it, loads the user and uses the DB role.
- Supporting endpoints: `GET /api/auth/me` (the SPA can't read the cookie to know who is logged in) and `POST /api/auth/logout` (only the server can clear an HttpOnly cookie).
- `COOKIE_SECURE` defaults to true; `false` is accepted only outside production (for browsers that refuse `Secure` cookies on `http://localhost`).
  **Trade-offs.**
- (+) XSS can't steal the token, and it never touches JS storage.
- (−) Cookies are sent automatically, so **CSRF protection becomes necessary** (ADR-014).
- (−) Two extra endpoints, and frontend and API must share an origin (ADR-014).
- (−) Logout clears the cookie but doesn't revoke the JWT server-side; a token copied before logout stays valid until expiry (≤ 1 h). HttpOnly makes copying it hard. A server-side denylist or per-user token version was rejected as unnecessary state for this kata.
- (−) XSS can still act as the user while the page is open; XSS prevention remains essential.
  **Alternatives.** `localStorage` bearer token (rejected by the developer: readable by any script); in-memory token + refresh cookie (more moving parts, refresh tokens out of scope); server-side sessions table (stateful, more infrastructure).
  **Consequences.** Tests send cookies and the CSRF header explicitly (`testing-strategy.md` §3.2). curl usage needs a cookie jar plus the header (README).

## ADR-008 Admin provisioning by seed script — Accepted

**Decision.** `prisma/seed-admin.ts` upserts an admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD` (≥ 12 chars) / optional `ADMIN_NAME`. Registration always creates `user`. No credentials in code or Git.
**Implementation note (Phase 4, decision unchanged).** The script is `src/scripts/seed-admin.ts` (`npm run seed:admin`; compiled: `npm run seed:admin:prod`) so it is type-checked, linted and built with the app. "Upsert" is defined as: no account → create admin; normal user with that email → promote **and replace the password** (whoever registered the email first loses access); admin with another password → set the configured password; otherwise no change. It never prints the password.

## ADR-009 Response envelope; 409 for state conflicts — Accepted

**Decision.** `{ data }` / `{ error: { code, message, details? } }`; codes per `api-design.md` §1.2; conflicts with current state → 409. Typed domain errors mapped by one error-handling middleware (also Zod errors, `P2002`, body-parser errors, CSRF failures, unknown → 500 without stack in production).
**Alternatives.** Bare resources; RFC 9457 problem+json; 422 for rule failures.

## ADR-010 Test against real PostgreSQL; no ORM mocks; injectable clock — Accepted

**Decision.** Integration tests run the real app against a dedicated `_test` database with real migrations; pure rules are unit-tested; time is injected.
**Alternatives.** Mocking Prisma (can't detect constraint, locking or transaction bugs); SQLite (no `FOR UPDATE`, different SQL); Testcontainers (heavier).
**Consequences.** Docker (or a local PostgreSQL) is needed for integration tests.

## ADR-011 Manual dependency injection via factories — Accepted

**Decision.** `createApp(deps)` and `createXService(deps)`; wiring in `server.ts` and test helpers. No DI container.

## ADR-012 Application clock is the source of "now" — Accepted

**Decision.** Business rules use `clock.now()`, passed into SQL as a parameter; audit timestamps may use DB `now()`.

## ADR-013 Non-UUID path IDs return 404 — Accepted

**Decision.** A malformed `:id` returns the resource's 404 code; the ID is checked before any query.

## ADR-014 CSRF protection and same-origin deployment — Accepted

**Context.** Cookie authentication (ADR-007) means the browser attaches the session to every request to the API, including requests triggered by other sites.
**Decision — three layers:**

1. **`SameSite=Strict`** on both cookies: modern browsers don't send them on any cross-site request.
2. **Signed double-submit token, cryptographically bound to the session.** At login (and from `/auth/me` if missing) the server sets `tb_csrf = <r>.<HMAC-SHA256(CSRF_SECRET, r + "." + jti)>`, where `r` is 32 bytes from `crypto.randomBytes` (base64url) and `jti` is the unique ID of the current session JWT. The cookie is readable by JS. Every authenticated POST/PUT/DELETE must send it in `X-CSRF-Token`. The server (a) requires the header, (b) compares header and cookie with `crypto.timingSafeEqual`, (c) recomputes the HMAC with the `jti` of the session verified by `authenticate` and compares it in constant time. A token from another session, a forged token or a missing token → 403 `CSRF_REJECTED`. Binding to the session stops an attacker from planting their own CSRF cookie (cookie tossing). `CSRF_SECRET` (≥ 32 chars) is separate from `JWT_SECRET`.
3. **Origin check** on every state-changing method (POST/PUT/PATCH/DELETE): `APP_ORIGIN` (the frontend origin, e.g. `http://localhost:5173`) is required configuration, validated at startup as an exact `scheme://host[:port]` origin. A present `Origin` header that doesn't exactly equal it → 403 `CSRF_REJECTED`. Requests without `Origin` (non-browser clients) pass this layer only; authenticated ones still need layer 2. This also protects register and login, which have no session yet (blocks login CSRF).

- **Same-origin deployment:** Vite proxies `/api` in development; in production the backend serves the SPA, or a reverse proxy routes `/api` on the same domain. **No CORS middleware.**
  **Alternatives.**
- _SameSite only:_ relies entirely on browser behaviour, with no protection for older browsers or same-site attackers on sibling subdomains.
- _Synchronizer token stored server-side:_ needs session state in the DB.
- _Custom-header-only check:_ depends on a perfect CORS setup.
- _Cross-site deployment_ (e.g. frontend and API on unrelated domains): needs `SameSite=None`, CORS with credentials and more care; rejected for this project.
  **Consequences.** The frontend's fetch wrapper adds one header; tests cover every layer. Any optional deployment must keep one origin (a platform rewrite of `/api`, or the backend serving the SPA).

## ADR-015 Configurable defensive limits aligned with DB ceilings — Accepted

**Context.** Absurd input (e.g. `tickets: 1e12`) should get a clear 400/409, not a PostgreSQL overflow → 500. These limits are **not assessment requirements**, and they must never conflict with database constraints.
**Decision.**

| Setting                                                  | Default   | Config range (validated at startup) | DB ceiling                                         |
| -------------------------------------------------------- | --------- | ----------------------------------- | -------------------------------------------------- |
| `MAX_TICKETS_PER_BOOKING`                                | 100 000   | 1 – 1 000 000                       | `CHECK (tickets BETWEEN 1 AND 1000000)`            |
| `MAX_SEATS_PER_EVENT` (capacity = available + confirmed) | 1 000 000 | 1 – 1 000 000 000                   | `CHECK (seats_available BETWEEN 0 AND 1000000000)` |
| Ticket price                                             | fixed     | 0 – 99 999 999.99                   | `numeric(10,2)`; totals `numeric(16,2)`            |

- The capacity limit counts confirmed tickets, so cancellations can never push `seats_available` above it.
- Config values above the ceiling stop the app at startup, so a valid request can never violate a CHECK.
  **Alternatives.** Hard-coded limits (not tunable); no limits (DB overflow errors surface as 500); `bigint` seats (Prisma returns `BigInt`, which doesn't serialise to JSON and complicates the code).
  **Consequences.** Two env settings documented in `.env.example`; boundary tests at limit and limit + 1.

## ADR-016 Bounded database waits; "busy" answers 503 (ISS-05) — Accepted (Phase 8)

**Context.** A booking waiting for an event's row lock holds a pooled connection. Measured in Phase 8 (Prisma 7.10.1 + `@prisma/adapter-pg`): a transaction that cannot start within `maxWait` fails with `P2028`; a plain query with no free connection fails with pg's `timeout exceeded when trying to connect`; and Prisma's transaction `timeout` does **not** interrupt a query waiting for a lock (it held the connection about 1.9 s and only the commit was refused). All of these surfaced as an unexplained 500.
**Decision.**

| Setting                   | Default | Effect                                                                           |
| ------------------------- | ------- | -------------------------------------------------------------------------------- |
| `DB_POOL_MAX`             | 10      | pg pool size per API process (1–100)                                             |
| `DB_POOL_TIMEOUT_MS`      | 5000    | longest wait for a free connection; also the transaction `maxWait`               |
| `DB_LOCK_TIMEOUT_MS`      | 2000    | PostgreSQL `lock_timeout` on every connection (must be below the next value)     |
| `DB_STATEMENT_TIMEOUT_MS` | 10000   | PostgreSQL `statement_timeout` on every connection; also the transaction timeout |

- `isDatabaseBusy` recognises `P2028`, SQLSTATE `55P03` (lock timeout) and `57014` (statement timeout) from the driver adapter, and the pool acquisition timeout. The error handler answers **503 `SERVICE_UNAVAILABLE`** with `Retry-After: 1` and a generic message, and logs a warning.
- Every one of these happens before `COMMIT`, so the transaction is rolled back. Integration tests on PostgreSQL hold the event row lock from another session (and exhaust a one-connection pool) and show: 503 within the lock timeout, no booking row, seats and status unchanged, success once the lock is free.
  **Alternatives.** Keep 500 (unexplained to clients); retry inside the server (hides overload and lengthens lock queues); `NOWAIT` locks (fails on any contention, even milliseconds).
  **Consequences.** Four documented settings; the lock order and transaction design of ADR-003 are unchanged; clients may retry a 503 safely.

## ADR-017 Trust only explicitly named proxies (ISS-06) — Accepted (Phase 8)

**Context.** Rate limits key on `req.ip`. Behind a reverse proxy every client has the proxy's address unless Express trusts `X-Forwarded-For`; trusting it from anyone lets a client invent a new address per request and escape the limits.
**Decision.** `TRUST_PROXY` is empty by default (trust nobody). A deployment sets the hop count of its own proxies (1–10) or their addresses/subnets (IPs, CIDR, `loopback`/`linklocal`/`uniquelocal`). `true`, `*`, `0.0.0.0/0`, `::/0` and malformed entries stop the app at startup.
**Alternatives.** `trust proxy = true` (spoofable); a fixed hop count in code (wrong for some deployments).
**Consequences.** One setting; tests on real requests show forwarded addresses are honoured only from a trusted peer.

## ADR-018 Request ids and structured logs — Accepted (Phase 8)

**Context.** The Phase 8 reliability checklist asks for correlation ids and structured logging; logs were plain `console` text.
**Decision.** Every response carries `X-Request-Id` (a well-formed incoming id of at most 64 letters, digits, `.`, `_`, `-` is kept, e.g. from a proxy; otherwise a UUID). Logs are one JSON object per line (`time`, `level`, `message`, `requestId`, error `name`/`code`/`message`/`stack`). Request bodies, cookies and headers are never logged. Error bodies are unchanged; the id travels only in the header. Shutdown closes idle connections at once and forces the rest after 10 s.
**Alternatives.** A logging library such as pino (another dependency for little gain at this size); adding `requestId` to error bodies (changes the approved envelope).
**Consequences.** Clients can quote `X-Request-Id` when reporting a 500; operators can search logs by it.

## ADR-019 Venues and one event per venue per calendar date — Accepted (enhancement, 2026-12-11)

**Context.** The developer asked for a venue list (20–30 Indian venues plus admin-added ones), a searchable venue picker that greys out venues already booked on the chosen date, and the rule "a venue hosts at most one event per calendar date" enforced by the backend, atomically, with soft-deleted events not counting.
**Decision.**

- **Data.** A `venues` table (name, city, active, predefined); `events.venue` text becomes `events.venue_id` (FK RESTRICT). Venues are unique by `(lower(name), lower(city))`, with names/cities stored trimmed with single spaces (CHECK), so "wankhede stadium" is "Wankhede Stadium".
- **The rule in the database.** `UNIQUE (venue_id, (starts_at AT TIME ZONE 'Asia/Kolkata')::date) WHERE deleted_at IS NULL`. PostgreSQL decides concurrent creates and updates: the second insert waits for the first transaction and fails with 23505, mapped by index name to 409 `VENUE_UNAVAILABLE`. An event never conflicts with itself; deleted events free the date. `timezone(text, timestamptz)` is immutable, so the expression is indexable.
- **Calendar date = India time** (developer decision, AMB-23): the same answer for every admin, wherever the browser is.
- **API** (developer decision, AMB-24): requests send `venueId` or `newVenue {name, city}`; responses keep `venue` (name) and add `venueId` and `city`. A new venue is created in the **same transaction** as the event (`INSERT … ON CONFLICT DO NOTHING`, then select), so it is reused when it exists, concurrent adds give one row, and a rejected event leaves no venue behind.
- **Picker.** `GET /api/venues?startsAt&excludeEventId` (admin) returns active venues with `occupied`, computed with the same SQL expression as the index. The UI disables booked venues; the server stays the authority.
- **Module.** A new `venues` module; `events → venues`. The admin-booking decision (AMB-18 revision: admins cannot book) is unchanged.

**Alternatives.** A stored `event_date` column set by the application (two sources of truth for the date; needs a CHECK to stay consistent); `SELECT … FOR UPDATE` on the venue row before inserting (works, but a check-then-insert that every write path must remember; the index cannot be forgotten); an exclusion constraint on time ranges (models overlap, not "one per date"); UTC dates (an evening event in India could land on the next date).
**Consequences.** One migration with hand-written SQL (expression indexes, curated rows, data move that refuses clashing legacy data). Event writes now run in a transaction. A venue cannot be deleted while events reference it; retiring one means `is_active = false`, for which there is no endpoint yet (a database change).

## ADR-020 Server-generated event codes — Accepted (enhancement, 2026-12-11)

**Context.** The developer asked that admins no longer type an event code (the internal UUID was already automatic). The assessment still requires unique codes and rejection of duplicates on add and update.
**Decision** (developer choices, AMB-27): the admin form has no code field; when a create has no code, the server takes `nextval('event_code_seq')` inside the create transaction and stores `EVT-` + the number padded to six digits (never truncated). The API still accepts a client code; `EVT-<digits>` is reserved for the server (400), except an update repeating the event's own code, so client codes and generated codes cannot collide. The unique index `events_code_key` stays the authority for every code. The edit form shows the code read-only.
**Alternatives.** Rejecting client codes (the assessment's duplicate rule would apply only to updates); `max(code)+1` (races between concurrent creates); a column default (Prisma would see a database default it cannot express exactly, risking drift); random codes (retry on collision); category + date codes (long, misleading after edits).
**Consequences.** Numbers have gaps after failed creates. The sequence is outside Prisma's schema (hand-written migration). Tests restart the sequence in the database reset.

## ADR-021 After-dark ticket design, motion and one WebGL hero — Accepted (enhancement, 2026-12-11)

**Context.** The developer asked for a more engaging customer UI with animation, motion graphics and 3D, inspired by ticketing but original and not template-like. Developer choices: an "after-dark stage" look; one WebGL hero plus CSS 3D elsewhere; the full treatment on the customer side and auth, admin calm; Motion and self-hosted fonts allowed.
**Decision.**

- **Visual language:** a night stage (dark tokens), cream paper tickets printed in ink, one spotlight colour for calls to action, category inks for ticket stubs; Big Shoulders Display / Instrument Sans / IBM Plex Mono bundled with Fontsource (no third-party font requests); hand-drawn SVG glyphs instead of emoji.
- **Tickets as the core object:** event cards, the booking panel, the printed confirmation and My Bookings stubs share one ticket form: perforation notches cut with CSS masks, so the stage shows through.
- **Motion with a job:** entrances that stage the content (staggered tickets, headline), feedback (stepper, total, sliding nav and chip highlights), and one celebration (ticket printing, confetti). `MotionConfig reducedMotion="user"` and a CSS rule honour "reduce motion"; no exit animations, so closing is immediate.
- **3D:** one lazily loaded three.js/React Three Fiber scene in the events hero (extruded tickets with notches, canvas-printed faces, sweeping spot lights, seeded dust; pauses off screen). It loads only with WebGL, a ≥ 768 px viewport and full motion; otherwise a CSS 3D still. Decorative and `aria-hidden`. Cards tilt in CSS 3D only for a fine pointer.
- **Behaviour added test-first:** event-type chips, ticket stepper, booking reference and barcode, countdown, 3D fallback choice. Every existing role, label and message kept, so the earlier tests still guard behaviour.

**Alternatives.** CSS-only 3D (lighter, no real 3D models); WebGL on several pages (heavier, more to maintain); a light poster theme or dual themes (1.5× effort).
**Consequences.** Initial JS 113.9 → 159.8 kB gzip (Motion); CSS 7.0 → 12.2 kB; fonts ≈ 95 kB woff2; the 3D chunk is 244.5 kB gzip and is fetched only where it plays. `TicketScene.tsx` is excluded from unit coverage (jsdom has no WebGL); its fallback is unit-tested and it renders in Playwright. Screenshots wait for entrances to settle.

## ADR-022 Live seat counts: Server-Sent Events fed by PostgreSQL LISTEN/NOTIFY — Accepted (enhancement, 2026-12-11)

**Context.** The UI promised "live seats", but counts refreshed only on page load or after one's own booking; a second browser stayed stale. The developer made live counts the product's main selling point and approved this technology (WebSockets had been listed out of scope unless approved).
**Decision.**

- **Source of truth: a database trigger.** `events_notify_seats` (AFTER UPDATE OF `seats_available`, `deleted_at`) calls `pg_notify('event_seats', {id, seatsAvailable, removed})`. NOTIFY is delivered only after commit, in commit order, and never for a rolled-back transaction, so a refused booking is never announced. Every write path is covered (book, cancel, add seats, edit, delete) without touching the services. No table or constraint changes.
- **Fan-out:** each API instance holds one dedicated `LISTEN` connection (outside the Prisma pool) and republishes in-process. Several instances each hear every change: no Redis or broker. After a lost connection the feed reconnects with backoff and tells streams to resync (fresh snapshot), because changes made meanwhile were not heard.
- **Transport: Server-Sent Events,** `GET /api/live/seats`. Updates flow one way; SSE is plain HTTP, so the existing session cookie authenticates it, the same-origin deployment and CSRF rules are unchanged (it is a GET), the browser reconnects by itself, and no library is needed. The stream starts with a snapshot of upcoming events; changes heard while it loads are held and sent after it, so a value never goes backwards.
- **Safeguards:** `LIVE_MAX_STREAMS` (1000, else 503), `LIVE_MAX_STREAMS_PER_USER` (5, else 429), `LIVE_STREAM_MAX_SECONDS` (900: the stream ends and the browser reconnects, so an expired or revoked session stops receiving), 25 s heartbeat, `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform` for proxies; payloads are parsed strictly and carry nothing but id, seats and removed. Streams end on shutdown.
- **Frontend:** one `EventSource` for the signed-in app (none before sign-in). Live numbers are used only while the stream is live; while reconnecting, pages show what they loaded. Cards, the details page, the booking dialog's limit and the admin table follow live counts; changes show briefly as "2 just booked" / "3 just opened up" (decorative, `aria-hidden`); removed events leave the list. A "Live" / "Reconnecting…" badge says which state applies.

**Alternatives.** WebSockets (two-way, more than needed, a library and a separate auth handshake, and still a cross-instance broadcast); polling every ~15 s (simple, but not live and many repeat requests); application-level publish after each service call (easy to miss a write path and to announce before commit).
**Consequences.** One extra PostgreSQL connection per API instance; one snapshot query per new stream (shared per resync). Event creation is not pushed (new events appear on the next load). Not covered by tests: the snapshot-query failure branch and the heartbeat tick. Live counts are a display aid: the server still decides every booking under its row lock (ADR-003).

## ADR-023 Transactional notification outbox, in-process worker and Resend — Accepted (V2 design approved in Phase 10, 2026-12-13; built in Phase 11)

**Context.** V2 sends email (waitlist availability in Phase 11; confirmations, reminders and change notices in Phase 12). An email must be sent only if the action that caused it committed, must not be lost on a restart, must not be sent twice, and the provider being down must never fail a booking, a cancellation or add-seats. The developer approved Resend as the provider and asked for no Redis and no extra services.
**Decision.**

- **Outbox.** The transaction that causes an email inserts a `notification_outbox` row (`enqueue(tx, …)`). It commits or rolls back with the action. A unique `dedupe_key` per logical notification (`INSERT … ON CONFLICT DO NOTHING`) makes each one exist at most once. No network call happens inside a database transaction.
- **Delivery.** A worker claims due rows with `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED)`, setting `status = 'sending'`, a lease (`locked_until`) and `attempts + 1`. It sends outside any transaction, then records the result in one transaction: a `notification_attempts` row plus a conditional update (`WHERE status = 'sending' AND attempts = <claimed>`), so a reclaimed lease cannot record twice. Rows left in `sending` by a crash are reclaimed when the lease ends.
- **Relevance check.** Just before sending, the worker re-reads the current data; a notification that no longer applies is marked `skipped` with a reason instead of being sent.
- **Retries.** Network errors, timeouts, 408, 429 and 5xx are retried after `min(base·2^(attempt−1), max)` ± 20 % jitter; other 4xx are permanent; after `NOTIFICATION_MAX_ATTEMPTS` the row is `failed`. Provider error messages are never stored or returned; only a code and the HTTP status.
- **Provider.** A provider-neutral `EmailSender` port with a Resend adapter (the official `resend` SDK, pinned) and a log adapter for development and tests. The outbox row id is sent as Resend's idempotency key, so a resend after a crash is not delivered twice. Requests have a timeout shorter than the lease. **Resend delivery is part of Phase 11** (developer decision D5, 2026-12-13), because the approved waitlist requirement is to email the next customer; Phase 12 adds the other notification types.
- **Worker.** `createWorker(deps) → { start, stop, tick }`, started in `server.ts` after the server listens and stopped first on shutdown (within the existing grace period). Ticks never overlap (`setTimeout` chaining + a running flag); every step is bounded by `WORKER_BATCH_SIZE`, sends are paced by `RESEND_MAX_PER_SECOND`, each step catches and logs its own errors, and the worker uses at most one pooled connection at a time. It can move to its own process later (an entry point that calls `start()`, with `WORKER_ENABLED=false` on the API) without changing business logic.

**Alternatives.** Sending inside the request (a slow or failed provider would fail or slow bookings); sending after commit from the request (lost on a crash between commit and send); Redis or a message broker (excluded); a cron library (unneeded: the database holds every schedule).
**Consequences.** Delivery is at least once with duplicate suppression by the provider's idempotency window. Emails can lag by up to one poll interval. Outbox history grows (retention is ISS-21). The worker shares the API's pool (ISS-22).

**As implemented (Phase 11, 2026-12-13).** Modules `notifications` (outbox `enqueue`, `createDelivery`, `EmailSender`, Resend and log senders, the availability template) and `worker` (`createWorker`), wired in `src/background.ts`; `notifications` never imports `waitlist`: each kind's recheck-and-render function (`Preparer`) is injected there. Tick order: expire windows → close removed/started events → process wake-ups → deliver, so an email queued in a tick goes out in the same tick. Recheck order: `event_unavailable` → `window_closed` → `not_customer` → `no_seats`. Expired leases with no attempts left become `failed` (`lease_expired`). Stored error codes are short words only (`timeout`, `send_error`, `network_error`, `prepare_error`, Resend's error name or `provider_error`); provider messages are never stored or logged. The Resend request is cancelled with `AbortSignal.timeout(EMAIL_SEND_TIMEOUT_MS)`; the delivery also races its own timer. Shutdown (`src/shutdown.ts`, revised in the Phase 11 review) is strictly sequential within the 10 s grace: stop accepting connections and end live streams → wait for in-flight requests (at most grace − `WORKER_STOP_TIMEOUT_MS` − 1 s, then force-close) → `worker.stop()` (at most `WORKER_STOP_TIMEOUT_MS`, ≤ 8000) → close the pool and seat feed (1 s reserve) → exit 0; a hard deadline exits 1 at 10 s. The worker may tick during the HTTP drain (the pool is still open). If a worker step outlives its stop timeout, it can fail against the closing pool; its row is then retried after its lease, and Resend's idempotency key prevents a duplicate. With `EMAIL_PROVIDER=log` a row is recorded as `sent` with no provider id. Production refuses to start without Resend settings.

## ADR-024 FIFO waitlist with one notification window per event and no reservation — Accepted (V2 design approved in Phase 10, 2026-12-13; built in Phase 11)

**Context.** Customers want to be told when a sold-out event has seats again. The developer approved a simple FIFO waitlist with notifications, **not** a reservation system: seats stay publicly bookable, the notified customer books through the normal booking API, and if someone else is faster they get the normal `409 INSUFFICIENT_SEATS`. Admins may join, view and leave waitlists but cannot book (AMB-18 unchanged).
**Decision.**

- **Entries.** `waitlist_entries` with a durable FIFO number (`seq`, an identity column) and status `waiting → notified → booked | expired | left | closed`. One active entry per user per event and **at most one `notified` entry per event** are enforced by partial unique indexes. Final states are final; rejoining creates a new entry at the back.
- **Wake-ups.** Booking by a notified customer, a cancellation and admin add-seats each write a `waitlist_wakeups` row (primary key `event_id`, so repeated signals merge) in their own transaction, after their seat change, still holding the event row lock. Leaving while notified does the same. Nothing is sent during the request.
- **Processing.** One function, `processEvent(tx, lockedEvent, now)`, decides everything while the event row is locked: close active entries of a deleted or started event; expire a window that has ended; stop while a window is open; stop when `seats_available = 0`; otherwise notify the earliest `waiting` entry **whose owner currently has the role `user`** (admins are filtered out inside the query, so they never block customers), set a window of `least(now + 30 min, starts_at)` and enqueue the availability email. One customer per run; the next follows when that window ends (booking, leaving or expiry).
- **Lock order** stays event → booking → waitlist entry → wake-up/outbox inserts. The worker locks event rows with `FOR UPDATE SKIP LOCKED` and takes a wake-up row only after the event lock, so it never waits for, or deadlocks with, API requests.
- **No inventory change.** Notifying, expiring and closing never touch `seats_available`.

**Alternatives.** Holding seats for the notified customer (rejected by the product decision); notifying several customers at once (approved design notifies one at a time); processing inside the request (slows the request and couples it to the waitlist); a `notified_at` per event instead of a wake-up table (loses signals).
**Consequences.** A large release reaches the queue one customer at a time, up to 30 minutes each (ISS-20). A failed email does not extend the window; the state is visible in the app. Admin entries are for tracking only.

**As implemented (Phase 11, 2026-12-13).** Module `waitlist`: routes/service/repository/rules for endpoints 18–20; `createWaitlistHooks` plugged into the `BookingHooks` and `InventoryHooks` ports that bookings and inventory own (no-op by default, so neither depends on the waitlist); `createWaitlistQueue` (`processEvent` and the worker steps). Leaving is allowed after the event starts (an active entry is closed by the worker anyway). An extra CHECK `waitlist_entries_window_pair_chk` keeps `notified_at` and `notification_expires_at` set together. Verified by integration tests on PostgreSQL, including six concurrency tests (stable over 5 runs), and by three Playwright journeys with the real worker.

## ADR-025 Event reminders with an activation cutoff — Accepted (V2 design, Phase 12; **not built: Phase 12 was intentionally skipped by the developer on 2026-12-13**)

**Decision (approved 2026-12-13).** 24-hour and 1-hour reminders are created by a worker sweep keyed by the event's start time, per user per event. Only confirmed bookings made at or after a stored activation time (`notification_settings.reminders_active_from`, set once when the worker first starts) qualify: bookings from before V2 never receive reminders. Reminders are never sent late; rescheduling skips the old ones. Event-change notices go to every user with a confirmed booking at fan-out time, including bookings made before V2 (D2). Details are in the Phase 10 report and will be written up in Phase 12.

## ADR-026 Admin analytics definitions — Accepted (V2 design approved 2026-12-13; built in Phase 13)

**Context.** Admins want to see how events sell. There is no payment gateway and no check-in, so the figures must not suggest money collected, refunds or attendance. Bookings and cancellations happen at different times, and a careless dashboard subtracts one month's cancellations from another month's bookings.

**Decision.**

- **Booking value, never revenue.** Gross booking value = Σ `total_price` of bookings (the stored price at booking time). Net booking value = gross minus the value of the **same cohort's** bookings cancelled since (= still-confirmed value). No revenue, refund, payment or attendance metric.
- **Two cohorts, labelled.** Bookings made (`booked_at` in the range; status as of now) and cancellations made (`cancelled_at` in the range), reported side by side and never netted against each other. Booking counts and ticket counts are always separate.
- **India calendar days, inclusive** (AMB-35): boundaries `(date)::timestamp AT TIME ZONE 'Asia/Kolkata'` compared with the raw columns (index-friendly). Default the last 30 days; at most `ANALYTICS_MAX_RANGE_DAYS`.
- **Events.** Removed events stay in history, marked. Capacity = `seats_available` + confirmed tickets (ADR-004); occupancy = confirmed ÷ capacity, `null` at capacity 0.
- **Trends.** Day, Monday week or month buckets, zero-filled with `generate_series`, two separate series.
- **Waitlist.** Customer entries only for demand and conversion (current role); admin entries separately (AMB-36). Conversion = customers who booked after an availability email ÷ availability emails sent. Only the Phase 11 kind `waitlist_tickets_available` exists; Phase 12 kinds were never built.
- **Read-only SQL aggregation** in a dedicated `analytics` module: a handful of parameterized queries per request, no rows loaded into memory, no N+1, no cache, no separate database.
- Interpretations: AMB-38…44.

**Alternatives.** Netting cancellations per period (misleading: mixes cohorts); materialized views or a separate analytics store (unnecessary at this scale); a chart library (plain SVG suffices, no new dependency).

**Consequences.** Figures are live and exact; each request costs a few aggregate queries, bounded by the range limit, the indexes and the statement timeout. The event table is not paginated (AMB-20).

## ADR-027 Partial cancellation with a cancellation history — Accepted (developer request, 2026-12-13; Phase 14)

**Context.** After Phase 7 the developer kept cancellation whole-booking ("Partial cancellation: not adopted"), and the Phase 13 prompt listed it as out of scope. On 2026-12-13 the developer asked for it ("allows user to partially cancel the tickets") and chose a cancellation history table over splitting bookings. This supersedes the Phase 7 decision; whole-booking cancellation stays available and is still the default.
**Decision.**

- **API.** `POST /api/bookings/:id/cancel` takes an optional body `{ "tickets": n }`. Without it (or with an empty body), every still-confirmed ticket is cancelled, exactly as before. With it, `n` must be a whole number from 1 to `MAX_TICKETS_PER_BOOKING` (400 otherwise) and at most the booking's still-confirmed tickets (409 `TOO_MANY_TICKETS` otherwise, checked under the lock after the existing checks).
- **Storage.** `bookings.tickets`, `unit_price` and `total_price` keep meaning _as booked_ and never change (the price snapshot, ADR-005, and the CHECK `total_price = unit_price * tickets` stay). A new column `bookings.cancelled_tickets` (default 0) holds how many are cancelled, with CHECKs `0 <= cancelled_tickets <= tickets` and `(status = 'cancelled') = (cancelled_tickets = tickets)`. The booking becomes `cancelled` (with `cancelled_at`) only when its last ticket is cancelled; until then it stays `confirmed`. A new table `booking_cancellations (id, booking_id, tickets, cancelled_at)` records every cancellation, including whole ones; its value is `bookings.unit_price × tickets`, computed, never stored, so it cannot drift. The migration backfills one row per already-cancelled booking.
- **One transaction,** same lock order as today (event, then booking): revalidate, conditional `UPDATE bookings SET cancelled_tickets = cancelled_tickets + n … WHERE cancelled_tickets + n <= tickets AND status = 'confirmed'`, insert the history row, return `n` seats, run the waitlist hook (seats released). The CHECKs make an over-cancel impossible even if the code were wrong.
- **Response.** The Booking keeps `tickets` and `totalPrice` (as booked) and adds `cancelledTickets`, `confirmedTickets`, `confirmedTotal` and `cancellations: [{ tickets, value, cancelledAt }]` (oldest first).
- **Analytics (ADR-026 definitions kept, made exact).** "Bookings made" splits by ticket: cancelled tickets/value = everything cancelled from the cohort since; still-confirmed tickets/value = the rest, so the two still add up to gross. `cancelled.bookings` counts fully cancelled bookings and `stillConfirmed.bookings` those with at least one confirmed ticket; the cancellation rate stays fully-cancelled bookings ÷ bookings. "Cancellations made" reads `booking_cancellations.cancelled_at`: count of cancellations, tickets and value. Event performance and trends follow the same rules; confirmed tickets = booked − cancelled.
- **Index.** `booking_cancellations (cancelled_at)` replaces `bookings_cancelled_at_idx` (analytics no longer reads `bookings.cancelled_at`), plus `(booking_id)` for the per-booking list.

**Alternatives.** Splitting the booking into a cancelled and a confirmed row (no new table, but one purchase becomes two bookings and booking counts inflate); reducing `bookings.tickets` in place (loses what was booked and breaks the price snapshot and analytics history); a stored value column (could drift from the price snapshot).
**Consequences.** One more table and column; My Bookings and analytics read both. The waitlist is woken by any cancellation, partial or whole. Refunds are still out of scope: the UI says "cancelled", never "refunded".

## ADR-028 Live waitlist updates on the existing live stream — Accepted (developer request, 2026-12-13; Phase 14)

**Context.** The developer asked that "when ticket is available in waitlist it get updated real time without refreshing the page", and chose: My Waitlist updates in place, and an alert appears on any page when it is the customer's turn. The app already holds one authenticated Server-Sent Events stream per tab (ADR-022), limited per account.
**Decision.**

- **Source of truth: a trigger,** like seat counts. `waitlist_entries_notify` (AFTER INSERT OR UPDATE) calls `pg_notify('waitlist_entries', {eventId, userId})`, delivered only after commit. Every write path (join, leave, notify, expire, book, close) is covered without touching the services. The payload carries ids only, never status or email.
- **Same stream, new frame.** `GET /api/live/seats` additionally sends `event: waitlist` with the signed-in account's own entries, exactly as `GET /api/waitlist/me` returns them: once after the seat snapshot, after every resync, and whenever a change concerns this account (its own entry changed, or an entry on an event where it has an entry changed, which can move its position). Loads for one stream are coalesced: at most one runs, and one more follows if a change arrived meanwhile, so the last frame is never older than the last change. No second connection, so the per-account stream limit is unchanged.
- **Privacy.** A frame only ever contains the stream owner's entries. Other accounts' changes only trigger a reload of the owner's own list.
- **Frontend.** The live store keeps the latest entries. My Waitlist shows them while the stream is live (and what it loaded otherwise). An alert (customers only, since admins are never notified) appears on every page for each `notified` entry: event name, head-start end time and a "Book now" link to the event; it can be dismissed for the rest of the tab session, and disappears by itself when the entry is no longer `notified`.

**Alternatives.** A second SSE endpoint per user (a second connection per tab, hitting the per-account limit sooner); polling My Waitlist (not live; repeat requests); pushing the change payload instead of the owner's list (positions of others would need recomputing on the client and the payload would leak other accounts' state).
**Consequences.** One query per affected stream per waitlist change (coalesced). The email (ADR-023) is still sent; the alert is additional, and only appears while the app is open.

## ADR-029 Deployment on Render: one container, log-only email allowed explicitly — Accepted (developer decision, 2026-12-13)

**Context.** The developer asked to deploy and chose Render, the API serving the built frontend, and log-only email. Until now production refused to start without Resend (a verified domain), and the README assumed a reverse proxy in front of the API and the static files. The live stream (ADR-022/028) and the in-process worker (ADR-023) need an always-on Node process, which rules out serverless hosts.
**Decision.**

- **One Docker web service plus Render PostgreSQL,** described in `render.yaml` (a Render Blueprint) at the repository root. The image builds the frontend and the backend; at start it runs `prisma migrate deploy`, then the idempotent admin seed when `ADMIN_EMAIL` and `ADMIN_PASSWORD` are set, then the server. Secrets (`JWT_SECRET`, `CSRF_SECRET`) are generated by Render; the admin credentials and `APP_ORIGIN` are entered in the Render dashboard, never committed.
- **Same origin without a proxy:** with `FRONTEND_DIST_DIR` set, Express serves the built SPA: hashed files under `/assets` cached for a year (immutable), other files briefly, and any other GET for a non-`/api` path answers `index.html` (no-cache) so client routes work on reload. `/api` behaviour is unchanged: an unknown `/api` path is still the JSON 404. The same security headers (helmet's CSP) apply to the page.
- **Log-only email in production only on request:** `ALLOW_LOG_EMAIL_IN_PRODUCTION=true` lets production start with `EMAIL_PROVIDER=log`; without it the old rule stands. The server logs a warning at start that no email leaves the server. Waitlist turns still reach customers in the app (alert and My Waitlist, ADR-028).
- **Behind Render's proxy:** `COOKIE_SECURE=true`, `TRUST_PROXY` set to the proxy hop count, `APP_ORIGIN` = the service's https URL.

**Alternatives.** A separate static site forwarding `/api` (two services; long-lived SSE through the forwarder not guaranteed); Railway or Fly.io (card required for an always-on service); keeping Resend mandatory (needs a domain the developer does not have).
**Consequences.** On Render's free plan the service sleeps after 15 idle minutes (the first request is slow; the worker, and so waitlist turns, pause while asleep) and the free database expires after 30 days. Emails are only logged. The image contains the Prisma CLI for migrations at start.

## ADR-030 One-click demo admin login for evaluators — Accepted (developer decision, 2026-12-13)

**Context.** The developer asked for a "log in as admin" button so an evaluator can try the admin side with one click, and chose to offer it on the live site too, knowing anyone with the link becomes an admin. This relaxes, for one switchable demo account, the rule that the public can never obtain an administrator.
**Decision.**

- `DEMO_ADMIN_LOGIN` (off by default) and `DEMO_ADMIN_EMAIL` (required when on). `GET /api/auth/demo` → `{ adminLogin }`; `POST /api/auth/demo-admin` (no body read, rate limited like login, Origin-checked) issues a normal session for that account only if it is an admin, else 503 `DEMO_UNAVAILABLE`. When off, the POST route does not exist (404).
- A **separate** account, "Demo Admin" (`demo-admin@example.com` on Render), created at container start with a random password that changes on every start and is never shown: it can only be used through the button. The developer's own admin login stays private. No password is in the frontend bundle.
- The login page shows "Continue as demo admin" only when the server offers it, with the note "a shared demo account, so anyone can change its events". The server logs a warning at start while the switch is on.

**Consequences.** Anyone with the link can create, edit and delete events, add seats and read analytics (aggregates; no customer emails). Demo data may be changed or removed by visitors; there is no automatic reset. Turn it off by setting `DEMO_ADMIN_LOGIN=false` in Render.
