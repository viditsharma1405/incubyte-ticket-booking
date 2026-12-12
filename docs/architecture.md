# Architecture

**Phase:** 2 — System Architecture. Status: **reviewed and approved by the developer (2026-12-10)**.
**Inputs:** approved Phase 1 documents (`requirements.md`, `business-rules.md`, `edge-cases.md`, `assumptions.md`).

Companion documents:

- `docs/database-design.md` — schema, ER diagram, constraints, transactions
- `docs/api-design.md` — endpoint contracts, cookies/CSRF, error convention
- `docs/testing-strategy.md` — TDD workflow and test architecture
- `docs/engineering-decisions.md` — architecture decision records (ADR-001…015)

---

## 1. Shape of the system

One deployable backend (modular monolith), one SPA frontend, one PostgreSQL database. No queues, caches or extra services (ADR-001). The browser reaches the SPA and the API on **one origin**, so the session cookie can be `SameSite=Strict` and no CORS is needed (ADR-014).

```mermaid
flowchart LR
    U[Browser] -->|same origin: HTTPS, JSON, HttpOnly session cookie + X-CSRF-Token header| O
    subgraph O[One origin]
        FE[Frontend SPA - React, TypeScript, Tailwind, Vite]
        BE
    end
    FE -->|fetch /api/*| BE
    subgraph BE[Backend - Node.js, Express 5, TypeScript]
        MW[Middleware: helmet, rate limit, JSON parser, cookie parser, origin check, authenticate, CSRF, requireRole] --> Modules[Modules: auth, users, events, inventory, bookings]
        Modules --> Prisma[Prisma Client]
    end
    Prisma -->|SQL, transactions, row locks| DB[(PostgreSQL 16)]
```

- **Development:** Vite dev server (`http://localhost:5173`) proxies `/api` to the backend (`http://localhost:3000`), so the browser sees one origin.
- **Production / optional deployment:** the backend serves the built SPA, or a reverse proxy / platform rewrite routes `/api` to the backend under the same domain. Hosting the frontend and API on different sites is **not supported** by this design (it would need `SameSite=None` cookies plus CORS with credentials; see ADR-014).

**Why a modular monolith.** The domain is small, and every important rule (no overselling, atomic cancel) needs one ACID transaction across events and bookings. A single process and database give that directly. Microservices would turn one transaction into a distributed-consistency problem for no benefit. Module boundaries keep the code organised as if it could be split later.

**Runtime environment.**

- Node.js ≥ 22 LTS (developer machine runs 25; `engines` will require ≥ 22).
- PostgreSQL 16 via Docker Compose on host port **5433** (a local PostgreSQL 14 already uses 5432). Any PostgreSQL ≥ 14 works.
- Vite as the frontend build tool and dev server (needed by React; pairs with Vitest).

---

## 2. Backend modules

| Module            | Responsibility                                                                                                                                               | Owns (data)                                             | Depends on               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- | ------------------------ |
| **auth**          | Register, login, logout, current user; password hashing; JWT issue/verify; session and CSRF cookies; `authenticate`, `requireCsrf`, `requireRole` middleware | — (uses users)                                          | users                    |
| **users**         | User persistence and lookup; admin seed script                                                                                                               | `users` table                                           | —                        |
| **events**        | Create, update, soft-delete, list upcoming, search                                                                                                           | `events` table, except `seats_available` after creation | —                        |
| **inventory**     | Every change to `seats_available` (decrement on booking, increment on cancellation, add seats), event row locks, seat limits                                 | `events.seats_available`                                | —                        |
| **venues**        | Venue list and occupancy for the admin form; resolves an event's venue (existing or new) inside the event's transaction; India calendar date                 | `venues` table                                          |
| **bookings**      | Book, my bookings, cancel; price snapshot; ownership; booking row locks                                                                                      | `bookings` table                                        | inventory                |
| **live**          | Live seat counts over SSE (ADR-022)                                                                                                                          | —                                                       | auth                     |
| **waitlist**      | Join, leave, list; wake-ups; `processEvent` (expire, close, notify the next customer) (ADR-024)                                                              | `waitlist_entries`, `waitlist_wakeups`                  | inventory, notifications |
| **notifications** | Outbox `enqueue`, claiming, delivery, retries, `EmailSender` port (Resend and log adapters), templates (ADR-023)                                             | `notification_outbox`, `notification_attempts`          | —                        |
| **worker**        | Tick loop: expiry, closing, wake-ups, delivery; start/stop (ADR-023)                                                                                         | —                                                       | waitlist, notifications  |
| **shared**        | Config, Prisma client, transaction runner, clock, errors, HTTP helpers, money helpers                                                                        | —                                                       | —                        |

### Boundary rules

1. A module writes only to data it owns. Bookings never runs `UPDATE events`; it calls inventory functions with the transaction client.
2. Modules use each other only through each module's public `index.ts`. Deep imports into another module's repository are blocked with ESLint `no-restricted-imports`.
3. Dependencies point one way: `bookings → inventory`, `auth → users`, `events → venues`. No cycles; `venues`, `inventory` and `users` depend only on `shared`. (The venues module reads `events` rows only to compute occupancy, with the same expression as the unique index.)
4. Cross-module work that must be atomic runs in one transaction opened by the calling service (bookings), which passes `tx` to inventory.

**Why inventory is separate from events although seats live on the `events` row.** Seat counts change under concurrency (book, cancel, add seats); other event fields change rarely and only by admins. Putting every seat mutation and every event row lock in one small module means there is exactly one place to review for oversell bugs. `PUT /api/events/:id` cannot touch seats (AMB-12), so events and inventory never write the same column.

### Layers inside a module

```
routes      → URL + middleware → controller (no logic)
controller  → validates input with Zod, calls service, maps result to DTO
service     → business rules, transactions, calls repositories / other modules
rules       → pure functions for business decisions (no I/O), unit-tested
repository  → Prisma queries only (plus the few parameterised raw locking queries)
mapper      → DB row ↔ API DTO (e.g. Decimal → "49.99")
```

Booking and cancellation decisions (`assertCanBook`, `assertCanCancel`) are pure functions that take the locked rows, the caller and `now`. They are unit-tested at exact boundaries and called **inside** the transaction on the locked rows.

### Backend component diagram

```mermaid
flowchart TB
    subgraph HTTP[HTTP layer]
        App[createApp: helmet, rate limit, json 10kb, cookie parser]
        Origin[origin check on unsafe methods]
        AuthMW[authenticate: session cookie]
        Csrf[requireCsrf: X-CSRF-Token]
        RoleMW[requireRole admin]
        ErrH[error handler]
    end

    subgraph AUTH[auth]
        AuthCtl[auth.controller] --> AuthSvc[auth.service]
        AuthSvc --> Hasher[password hasher]
        AuthSvc --> Tokens[token service: JWT + CSRF token]
        AuthCtl --> Cookies[cookie writer]
    end

    subgraph USERS[users]
        UserRepo[users.repository]
        Seed[seed-admin script]
    end

    subgraph EVENTS[events]
        EvtCtl[events.controller] --> EvtSvc[events.service] --> EvtRepo[events.repository]
    end

    subgraph INV[inventory]
        InvCtl[inventory.controller: add-seats] --> InvSvc[inventory.service] --> InvRepo[inventory.repository: lock event, conditional seat updates]
    end

    subgraph BKG[bookings]
        BkgCtl[bookings.controller] --> BkgSvc[bookings.service] --> BkgRepo[bookings.repository: lock booking, conditional cancel]
        BkgSvc --> Rules[booking.rules: pure]
    end

    subgraph SHARED[shared]
        Tx[transaction runner]
        Clock[clock]
        Errors[AppError types]
        Config[config: Zod-validated env and limits]
    end

    App --> AuthCtl & EvtCtl & InvCtl & BkgCtl
    AuthMW --> Tokens
    AuthMW --> UserRepo
    Csrf --> Tokens
    AuthSvc --> UserRepo
    Seed --> UserRepo
    Seed --> Hasher
    BkgSvc --> InvSvc
    BkgSvc --> Tx
    InvSvc --> Tx
    InvSvc --> Clock
    BkgSvc --> Clock
    EvtSvc --> Clock
    UserRepo & EvtRepo & InvRepo & BkgRepo --> Prisma[(Prisma Client to PostgreSQL)]
```

### Route ownership

| #   | Route                            | Module    | Source                                            |
| --- | -------------------------------- | --------- | ------------------------------------------------- |
| 1   | `POST /api/auth/register`        | auth      | Assessment                                        |
| 2   | `POST /api/auth/login`           | auth      | Assessment                                        |
| 3   | `POST /api/events`               | events    | Assessment                                        |
| 4   | `GET /api/events`                | events    | Assessment                                        |
| 5   | `GET /api/events/search`         | events    | Assessment                                        |
| 6   | `PUT /api/events/:id`            | events    | Assessment                                        |
| 7   | `DELETE /api/events/:id`         | events    | Assessment                                        |
| 8   | `POST /api/events/:id/book`      | bookings  | Assessment                                        |
| 9   | `POST /api/events/:id/add-seats` | inventory | Assessment                                        |
| 10  | `GET /api/bookings/me`           | bookings  | Assessment                                        |
| 11  | `POST /api/bookings/:id/cancel`  | bookings  | Assessment                                        |
| 12  | `GET /api/health`                | shared    | Optional (approved)                               |
| 13  | `GET /api/auth/me`               | auth      | Supporting, required by cookie sessions (ADR-007) |
| 14  | `POST /api/auth/logout`          | auth      | Supporting, required by cookie sessions (ADR-007) |
| 15  | `GET /api/events/:id`            | events    | Supporting (Phase 7), details page                |
| 16  | `GET /api/venues`                | venues    | Enhancement (ADR-019), admin venue picker         |
| 17  | `GET /api/live/seats`            | live      | Enhancement (ADR-022)                             |
| 18  | `POST /api/events/:id/waitlist`  | waitlist  | V2 Phase 11 (ADR-024)                             |
| 19  | `GET /api/waitlist/me`           | waitlist  | V2 Phase 11 (ADR-024)                             |
| 20  | `DELETE /api/waitlist/:id`       | waitlist  | V2 Phase 11 (ADR-024)                             |

**The assessment specifies 11 endpoints (1–11).** `GET /api/health` is an optional 12th. Endpoints 13–14 exist only because the token is now an HttpOnly cookie: JavaScript can neither read it to learn who is logged in nor delete it to log out. `/api/events/search` is registered before `/api/events/:id` (EC-SRC-12).

### Composition and dependency inversion

- `createApp(deps)` builds the Express app from explicitly passed dependencies (Prisma client, clock, config). `server.ts` passes the real ones; tests pass a test DB client and a controllable clock. No DI container (ADR-011).
- Services get collaborators through factory functions (`createBookingService({ inventory, bookingRepo, tx, clock })`). This serves testing and module boundaries, not abstraction for its own sake.
- No generic repository base class, no CQRS, no event bus.

### Proposed backend layout (created in Phase 3)

```
backend/
  prisma/ schema.prisma, migrations/
  src/
    server.ts                 # starts HTTP server (and serves the SPA build in production)
    scripts/seed-admin.ts     # admin seed CLI (Phase 4: under src/ so it is type-checked and compiled)
    app.ts                    # createApp(deps)
    config/env.ts             # Zod-validated environment, including defensive limits
    shared/ db/ clock/ errors/ http/ money/
    modules/
      auth/ users/ events/ inventory/ bookings/
        index.ts              # public API of the module
        *.routes.ts *.controller.ts *.service.ts *.repository.ts *.schemas.ts *.mapper.ts
        *.rules.ts            # where pure rules exist
        *.test.ts             # unit tests next to code
  tests/
    integration/              # Supertest + real PostgreSQL
    helpers/                  # db reset, factories, session/CSRF helpers, fixed clock
```

---

## 3. Booking transaction

All three booking checks (deletion state, start time, seat availability) happen **while holding the event row lock**. The seat decrement is additionally a conditional update, so even a logic bug can't make inventory negative (ADR-003).

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant M as Middleware
    participant C as bookings.controller
    participant S as bookings.service
    participant I as inventory
    participant DB as PostgreSQL

    User->>M: POST /api/events/:id/book {tickets} + session cookie + X-CSRF-Token
    M->>M: origin check, authenticate (401), CSRF (403)
    M->>C: req.user
    C->>C: Zod: tickets integer 1..MAX_TICKETS_PER_BOOKING (else 400)
    C->>S: book(userId, eventId, tickets)
    S->>DB: BEGIN
    S->>I: lockEvent(tx, eventId)
    I->>DB: SELECT id, starts_at, ticket_price, seats_available, deleted_at FROM events WHERE id = $1 FOR UPDATE
    Note over I,DB: concurrent writers of this event wait here
    I-->>S: locked event (or none)
    S->>S: assertCanBook(event, tickets, now): none or deleted → 404, starts_at <= now → 409 EVENT_STARTED, tickets > seats → 409 INSUFFICIENT_SEATS
    S->>I: decrementSeats(tx, eventId, tickets)
    I->>DB: UPDATE events SET seats_available = seats_available - $n WHERE id = $1 AND deleted_at IS NULL AND seats_available >= $n
    alt 0 rows updated (safeguard; should be impossible under the lock)
        S->>DB: ROLLBACK
        S-->>User: 409 INSUFFICIENT_SEATS
    else 1 row updated
        S->>DB: INSERT booking (confirmed, unit_price = locked ticket_price, total_price = price × tickets, booked_at = now)
        S->>DB: COMMIT
        S-->>User: 201 { data: booking }
    end
    Note over S,DB: any error → ROLLBACK: seats and bookings unchanged
```

## 4. Cancellation transaction

The only read before the transaction is the booking's `event_id`, used to know which event row to lock first. **Every critical check is repeated inside the transaction on locked rows.** Lock order is event → booking, the same as every other operation.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant M as Middleware
    participant S as bookings.service
    participant I as inventory
    participant B as bookings.repository
    participant DB as PostgreSQL

    User->>M: POST /api/bookings/:id/cancel + session cookie + X-CSRF-Token
    M->>M: origin check, authenticate (401), CSRF (403)
    M->>S: cancel(userId, bookingId)
    S->>B: findEventId(bookingId)
    B->>DB: SELECT event_id FROM bookings WHERE id = $1 (no lock)
    alt not found
        S-->>User: 404 BOOKING_NOT_FOUND
    end
    S->>DB: BEGIN
    S->>I: lockEvent(tx, eventId)
    I->>DB: SELECT ... FROM events WHERE id = $eventId FOR UPDATE
    S->>B: lockBooking(tx, bookingId)
    B->>DB: SELECT ... FROM bookings WHERE id = $bookingId FOR UPDATE
    S->>S: assertCanCancel(booking, event, userId, now)
    Note over S: owner? else 403 NOT_BOOKING_OWNER. status confirmed? else 409 BOOKING_ALREADY_CANCELLED. event deleted? allowed, recorded as removed (ADR-006). starts_at > now? else 409 EVENT_STARTED
    S->>B: markCancelled(tx, bookingId, now)
    B->>DB: UPDATE bookings SET status='cancelled', cancelled_at=$now WHERE id=$1 AND status='confirmed'
    alt 0 rows (safeguard; impossible under the row lock)
        S->>DB: ROLLBACK
        S-->>User: 409 BOOKING_ALREADY_CANCELLED
    else 1 row
        S->>I: incrementSeats(tx, eventId, booking.tickets)
        I->>DB: UPDATE events SET seats_available = seats_available + $n WHERE id = $eventId
        S->>DB: COMMIT
        S-->>User: 200 { data: booking (cancelled) }
    end
```

**Exactly-once restoration:** seats are incremented only after the conditional update changed exactly one row, inside the same transaction. A second cancel (sequential or concurrent) waits for the locks, then sees `status = 'cancelled'` and fails with 409 without touching seats.

## 5. Add-seats transaction

```
BEGIN
  lockEvent (FOR UPDATE)                     → none/deleted → 404, started → 409 EVENT_STARTED
  sum confirmed tickets for the event        (stable: bookings/cancels need the same lock)
  seats_available + confirmed + n > MAX_SEATS_PER_EVENT → 409 SEAT_LIMIT_EXCEEDED
  UPDATE events SET seats_available = seats_available + n WHERE id = $1
COMMIT
```

The limit is on the event's **total capacity** (available + confirmed), so cancellations can never push `seats_available` past it (database-design §6.4, ADR-015).

## 6. Concurrency summary

| Operation               | Locks (in order)                  | Checks done under lock                                 | Extra safeguard                                                                  |
| ----------------------- | --------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Book                    | event                             | deleted, started, seats ≥ tickets                      | conditional decrement `WHERE seats_available >= n`; CHECK `seats_available >= 0` |
| Cancel                  | event → booking                   | owner, status, deletion state, started                 | conditional `WHERE status = 'confirmed'`; CHECK on `cancelled_at`                |
| Add seats               | event                             | deleted, started, capacity limit                       | CHECK `seats_available <= 1 000 000 000`                                         |
| Update / delete event   | event (implicit, single `UPDATE`) | deleted (`WHERE deleted_at IS NULL`), started (update) | unique code index                                                                |
| Create event / register | —                                 | —                                                      | unique index (`P2002` → 409)                                                     |

- One consistent lock order (event before booking) means no deadlock cycle can form. If PostgreSQL ever reports a deadlock or a lock timeout, the transaction rolls back and the API returns 500 with no partial state.
- Isolation `READ COMMITTED` (PostgreSQL default) is enough: a `FOR UPDATE` that waited re-reads the newest committed row version before continuing.
- Locks are per event; bookings for different events never wait for each other.

---

## 7. Security architecture

| Concern                | Design                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session token          | HS256 JWT (`sub`, `role`, `jti`, `exp` 1 h), algorithm pinned on verify, `JWT_SECRET` ≥ 32 chars. Sent **only** as cookie `tb_session`: `HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=3600`. Never in a response body, never readable by JavaScript (ADR-007).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| CSRF                   | Three layers (ADR-014): (1) `SameSite=Strict` session cookie; (2) **signed double-submit token, cryptographically bound to the session**: login and `/auth/me` set cookie `tb_csrf` (`Secure; SameSite=Strict; Path=/`, readable by JS) = `r.HMAC-SHA256(CSRF_SECRET, r + "." + jti)` with `r` = 32 random bytes. Every state-changing request with a session must send it back in `X-CSRF-Token`; the server requires the header, compares it with the cookie using `crypto.timingSafeEqual`, and recomputes the HMAC with the `jti` of the verified session (constant-time compare). Tokens from other sessions or forged tokens → 403; (3) **Origin check**: `APP_ORIGIN` (the frontend origin) is required config, validated at startup; any POST/PUT/PATCH/DELETE whose `Origin` header is present and not exactly `APP_ORIGIN` → 403. Register and login have no session yet and are protected by the Origin check (blocks login CSRF). |
| Current user           | `authenticate` reads the cookie, verifies the JWT, loads the user by id. Deleted users get 401, and role changes take effect immediately; the DB role is used for authorization.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Authorization          | `requireRole('admin')` on admin routes. Ownership is checked inside the cancellation transaction (bookings service), not in middleware.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Passwords              | bcrypt (`bcryptjs`) cost 12 (`BCRYPT_ROUNDS`, lowered only in tests). 8–72 chars. Never logged or returned.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Login enumeration      | Same 401 `INVALID_CREDENTIALS` for unknown email and wrong password; dummy hash compare for unknown emails.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Logout                 | Clears `tb_session` and `tb_csrf`. The JWT stays cryptographically valid until expiry; with HttpOnly cookies it can't be read by scripts, and the 1-hour expiry bounds the risk. Server-side revocation is out of scope (documented trade-off).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Admin creation         | Only the seed script (`src/scripts/seed-admin.ts`, `npm run seed:admin`) from `ADMIN_EMAIL` / `ADMIN_PASSWORD`; registration strips `role` (ADR-008).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Input validation       | Zod on every body, path and query param; unknown fields stripped; body ≤ 10 kb; malformed JSON → 400. Defensive limits are configurable (ADR-015).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| SQL injection          | Prisma parameterised queries; raw SQL only via tagged `$queryRaw` (parameterised).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Rate limiting          | `express-rate-limit`: register + login together 10 req/min/IP (`AUTH_RATE_LIMIT_MAX`); all API 300 req/15 min/IP (`API_RATE_LIMIT_MAX`); in-memory, single process. `req.ip` honours `X-Forwarded-For` only from proxies named in `TRUST_PROXY` (ADR-017).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Headers / CORS         | `helmet` defaults. **No CORS middleware**: same-origin only, so browsers block cross-origin reads by default.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Cookies in development | `COOKIE_SECURE=true` by default. Chrome and Firefox accept `Secure` cookies on `http://localhost`; `COOKIE_SECURE=false` is allowed only for local development and refused at startup when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Errors                 | Central handler; unknown errors → 500 `INTERNAL_ERROR` without stack in production.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Configuration          | `config/env.ts` validates all env vars and limits at startup; process exits with a clear message if missing, weak or out of range. `.env.example` has placeholders only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Frontend               | Never sees the JWT. Reads `tb_csrf` and sends it as `X-CSRF-Token` on unsafe requests. React escaping, no `dangerouslySetInnerHTML`. On 401: clear auth state and go to login.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

**Residual risk, stated honestly:** HttpOnly stops token _theft_ by XSS, but an XSS payload running in the page could still make requests as the user while the page is open (it can read `tb_csrf`). XSS prevention therefore remains essential: React escaping, no raw HTML, helmet's default headers.

---

### Reliability and observability (Phase 8)

- Database waits are bounded (pool acquisition, `lock_timeout`, `statement_timeout`); a busy database answers 503 with `Retry-After`, after rollback (ADR-016).
- `X-Request-Id` on every response; JSON log lines with the request id; no bodies, cookies or headers logged (ADR-018).
- `GET /api/health` checks the database; graceful shutdown stops accepting connections, finishes in-flight requests (at most 10 s) and closes the pool.

## 8. Frontend architecture (implemented in Phase 7)

- Vite + React + TypeScript + Tailwind; React Router.
- `api/` — one fetch wrapper: same-origin requests (cookies sent automatically), adds `X-CSRF-Token` from the `tb_csrf` cookie on POST/PUT/DELETE, parses the envelope, throws typed `ApiError`.
- `auth/` — `AuthProvider` calls `GET /api/auth/me` on load to find the current user; `login`, `logout` call the API; `RequireAuth` / `RequireAdmin` guards.
- Pages: Login, Register, Events (dashboard + search/filter + booking dialog), My Bookings, Admin (create, edit, delete, add seats).
- Display rules mirror the server and are never trusted: Book disabled when `seatsAvailable === 0` or `startsAt <= now`; Cancel shown when the booking's `cancellable` is true; removed events labelled "Event removed".

**As implemented (Phase 7)** — `frontend/src`:

- `api/` — `client.ts` (the only `fetch`; CSRF header; `onSessionExpired` listeners for 401 `UNAUTHENTICATED`), one typed module per backend area (`auth`, `events`, `bookings`, `health`), `types.ts` mirroring the API DTOs (money as strings).
- `auth/` — `AuthProvider` (the only global state: loading / anonymous / authenticated), `RequireAuth`, `RequireAdmin`, `GuestOnly`.
- `components/ui/` — the design system (Button, fields, Alert, Icon, EmptyState, PageHeader, Spinner, accessible Modal); `components/layout/` — app shell (stage lights, nav, page entrances). Visual language and motion: ADR-021; tokens in `index.css`.
- `features/live/` — live seat counts (ADR-022): one `EventSource` store, `LiveSeatsProvider` (signed-in only), `useLiveSeats()`, the Live badge and change notes. Backend counterpart: `modules/live` (LISTEN feed, `GET /api/live/seats`) and the `events_notify_seats` trigger.
- `features/stage/` — the events hero: `StageHero` chooses the lazily loaded WebGL `TicketScene` (three.js + React Three Fiber) or the CSS 3D `StillTickets`.
- `features/` — UI pieces per domain: `events` (EventCard, EventFilters, category styles, display rules), `bookings` (BookingDialog, BookingItem, CancelDialog), `admin` (event form rules, DeleteEventDialog, AddSeatsDialog).
- `pages/` — route components: auth, events (list, details `/events/:id`), bookings, admin (dashboard, `/admin/events/new`, `/admin/events/:id/edit`).
- `lib/` — formatting (`money`, `dates`), `errors` (server details → field messages), `useAsyncData` (per-page loading/error/success, ignores stale answers).
- Data is fetched per page; there is no client cache or global store. Pages update locally from the server's answer (e.g. the booking or event returned) and reload on a 409.
- Tests: React Testing Library per page (API modules mocked); Playwright in `frontend/e2e` against the compiled API and the production build.

---

## 9. Requirement coverage

| Requirement group | Covered by                                                    |
| ----------------- | ------------------------------------------------------------- |
| FR-PLT-01…03      | §1, §2, §8                                                    |
| FR-AUTH-01…06     | auth + users modules, §7, `api-design.md` §3                  |
| FR-EVT-01…07      | events module, `database-design.md` §3.3, `api-design.md` §4  |
| FR-BKG-01…08      | inventory + bookings modules, §3–6, `database-design.md` §5–6 |
| FR-FE-01…15       | §8 (details Phase 7)                                          |
| NFR-01, NFR-02    | `testing-strategy.md`                                         |
| NFR-05…12         | §6, §7, `database-design.md`                                  |
| NFR-13            | §2                                                            |
| PRC-*             | `engineering-context.md`, Phase 9                             |

## 10. Waitlist and notifications (V2 Phase 11; ADR-023, ADR-024)

**Dependency direction.** `bookings` and `inventory` each own a small hooks interface (`BookingHooks`, `InventoryHooks`) called inside their existing transaction; `app.ts` plugs in the waitlist implementation. `waitlist → inventory` (to lock the event row) and `waitlist → notifications` (to enqueue); `worker → waitlist, notifications`. `notifications` imports no domain module: the waitlist supplies the function that re-checks and gathers an availability email's data before sending. No cycles.

**Lock order** (unchanged and extended): event row → booking row → waitlist entry → inserts into `waitlist_wakeups` / `notification_outbox`.

| Operation                | Transaction (one, READ COMMITTED)                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Book (users only)        | V1 steps → `afterBooked`: lock the user's active entry for the event, mark it `booked`; if it was `notified`, insert a wake-up (`notified_user_booked`) |
| Cancel                   | V1 steps → `afterCancelled`: insert a wake-up (`seats_released`)                                                                                        |
| Add seats (admin)        | V1 steps → `afterSeatsAdded`: insert a wake-up (`seats_added`)                                                                                          |
| Join                     | lock event → checks → insert `waiting` (unique index decides duplicates)                                                                                |
| Leave                    | read entry's event → lock event → lock entry → owner/active checks → `left`; if it was `notified`, insert a wake-up (`notified_user_left`)              |
| Worker: wake-up          | `SELECT … FROM events FOR UPDATE SKIP LOCKED` → `DELETE FROM waitlist_wakeups … RETURNING` → `processEvent`                                             |
| Worker: expiry / closing | lock event `SKIP LOCKED` → `processEvent`                                                                                                               |
| Worker: delivery         | claim rows (`FOR UPDATE SKIP LOCKED`, lease) → re-check and send **outside** any transaction → record the attempt and result in one transaction         |

`processEvent(tx, lockedEvent, now)` is the only code that notifies: (1) removed or started → close active entries, stop; (2) expire an ended window; (3) a window is open → stop; (4) no seats → stop; (5) pick the earliest `waiting` entry whose owner has the role `user`; (6) mark it `notified` with a window of `least(now + 30 min, starts_at)`; (7) enqueue the availability email. It never changes `seats_available`.

**Worker lifecycle.** `server.ts` starts the worker in the `listen` callback when `WORKER_ENABLED` is true, and stops it first on shutdown (`WORKER_STOP_TIMEOUT_MS` < the 10 s grace period). Ticks are chained with `setTimeout` and guarded by a running flag; each step is bounded and catches its own errors. Several instances are safe (SKIP LOCKED, leases, conditional updates). Email goes through Resend (`EMAIL_PROVIDER=resend`) or is only logged (`log`, the default for development and tests).

## 11. Admin analytics (V2 Phase 13; ADR-026)

- **Module `analytics`** (`routes → controller → service → repository`): read-only. The repository runs a few parameterized aggregate queries (one per block) on `bookings`, `events`, `venues`, `waitlist_entries`, `notification_outbox` and `users`; it imports no other module. Every query uses the existing pool and its `statement_timeout`.
- **Routes** `GET /api/admin/analytics/{overview,events,trends,waitlist}` behind `authenticate` and `requireRole('admin')` (GET needs no CSRF token).
- **India dates.** The service resolves `from`/`to` (defaults, limit) from the injectable clock; SQL turns them into instants with `('YYYY-MM-DD'::date)::timestamp AT TIME ZONE 'Asia/Kolkata'` and compares the raw `timestamptz` columns, so range predicates can use indexes.
- **Queries** (as built): overview is one statement (two CTEs: bookings made, cancellations made); events sums the cohort per event and current confirmed tickets in one grouped pass over the listed events; trends zero-fills with `generate_series`; waitlist is one pass over `waitlist_entries` joined to users, events and the set of sent availability emails. Indexes: `database-design.md` 8b.
- **Frontend** `/analytics` (`RequireAdmin`, nav item for admins): filters in the URL; the default range is computed once and sent explicitly so all sections ask for the same days; overview, events and waitlist load together, the trend separately (granularity refetches only it). The chart is plain SVG (no new dependency) with a legend, tooltip, keyboard reading and a table view.
- **Phase 12 was skipped** by the developer: no notification history, confirmations, reminders or change emails exist.
