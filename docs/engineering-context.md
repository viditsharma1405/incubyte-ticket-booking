# Engineering Context

## Project
Incubyte TDD Kata: Event Ticket Booking System. Spec: `docs/assignment.pdf` (authoritative). Project rules: `CLAUDE.md`.

## Current Status
- Current phase: **Phase 3 — Project Foundation: complete and committed (20 commits, 2026-12-11), awaiting developer review**
- Completed phases: Phase 1 (approved 2026-12-10); Phase 2 (approved 2026-12-10; ADR-001…015 Accepted)
- Next phase: Phase 4 — Authentication (`prompts/phase-prompts/phase-04-auth.md`), only after Phase 3 approval

## Documents
- Phase 1 (approved): `requirements.md` (+ traceability matrix), `business-rules.md`, `edge-cases.md`, `assumptions.md`
- Phase 2 (approved): `architecture.md`, `database-design.md`, `api-design.md`, `testing-strategy.md`, `engineering-decisions.md` (ADR-001…015, all Accepted)

## Approved decisions
- Phase 1: AMB-01 all event endpoints need a session; AMB-02 admin via seed script from env; AMB-07 soft delete; AMB-17 trailer `Co-authored-by: Claude Code <AI@users.noreply.github.com>` after two blank lines (`git commit --cleanup=verbatim`); AMB-22 `prompts/phase-prompts/` + `prompts/sessions/`.
- Phase 2 review: modular monolith; modules auth/users/events/inventory/bookings; routes → controller → service → repository; `SELECT … FOR UPDATE`; Decimal money + price snapshot; soft delete with codes reserved permanently; bookings of deleted events stay confirmed and owners can cancel before start (seats return to the hidden event); 409 for conflicts; Express 5; PostgreSQL in Docker on 5433; optional health endpoint.

## Key Phase 2 decisions (Accepted)
- ADR-007: JWT only in cookie `tb_session` (HttpOnly, Secure, SameSite=Strict, Path=/api, 1 h). No localStorage, no token in bodies. Supporting endpoints `GET /api/auth/me`, `POST /api/auth/logout`.
- ADR-014: CSRF = SameSite=Strict + signed double-submit (`tb_csrf` = r.HMAC-SHA256(CSRF_SECRET, r.jti), sent as `X-CSRF-Token` on authenticated POST/PUT/DELETE; verified with timingSafeEqual against the verified session's jti) + Origin check (present `Origin` must exactly equal required config `APP_ORIGIN`) on all state-changing methods. Same-origin deployment (Vite proxy in dev); no CORS.
- ADR-003: lock order always event → booking. Booking checks deleted/started/seats under the event lock + conditional decrement `WHERE seats_available >= n`. Cancel: read event_id → BEGIN → lock event → lock booking → revalidate owner/status/deletion/start → conditional cancel (`WHERE status='confirmed'`, must hit 1 row) → only then increment seats → COMMIT.
- ADR-004/010–013: seat counter on event row; integration tests on real PostgreSQL; factory DI; injectable clock; malformed IDs → 404.
- ADR-015: configurable limits `MAX_TICKETS_PER_BOOKING` (default 100 000, max 1e6) and `MAX_SEATS_PER_EVENT` (capacity, default 1e6, max 1e9), each matched by a DB CHECK ceiling.
- ADR-005 fix: `total_price numeric(16,2)` (the old `numeric(12,2)` could overflow).

## Endpoints
11 from the assessment + optional `GET /api/health` (12th) + 2 supporting auth endpoints (`/api/auth/me`, `/api/auth/logout`) required by cookie sessions = 14 total.

## Technology Stack (installed in Phase 3; exact versions pinned in package.json)
- Backend: Node ≥ 22.12 (dev: 25.2), TypeScript 6.0.3 (not 7: typescript-eslint 8.75 supports < 6.1), Express 5.3.0, Zod 4.6.7, Prisma 7.10.1 + @prisma/adapter-pg + pg 8.23.1 (Prisma 7 requires a driver adapter), helmet 9.0.0. Dev: tsx, Vitest 5.1.2, Supertest 7.3.2, ESLint 10.16 + typescript-eslint 8.75, Prettier 3.10.2.
- Not yet installed (added in their phases): jsonwebtoken, bcryptjs, cookie-parser, express-rate-limit.
- npm `overrides`: `effect` 3.22.6 (fixes high-severity ReDoS advisory in Prisma CLI dependency, dev-only). `npm audit`: 0 vulnerabilities in both packages.
- Prisma CLI `latest` tag is an RC (8.0.0-rc.42) — deliberately pinned to stable 7.10.1.
- Database: PostgreSQL 16.16 (postgres:16-alpine) via `backend/docker-compose.yml`, bound to 127.0.0.1:5433; init script creates `<POSTGRES_DB>_test`.
- Frontend: React 19.3.1, React Router 8.5.4, Vite 8.4.2, Tailwind 4.3.5 (@tailwindcss/vite), TypeScript 6.0.3; Vitest + jsdom + RTL 16 + jest-dom 8; ESLint (replaced the template's oxlint to match the approved stack).

## Database Design
- `users`(id, name, email unique lowercase, password_hash, role user|admin, timestamps)
- `events`(id, code unique incl. deleted, name, venue, category enum, starts_at, ticket_price numeric(10,2) ≥ 0, seats_available int 0..1e9, timestamps, deleted_at)
- `bookings`(id, user_id FK RESTRICT, event_id FK RESTRICT, tickets 1..1e6, unit_price numeric(10,2), total_price numeric(16,2) = unit_price × tickets, status confirmed|cancelled, booked_at, cancelled_at iff cancelled)
- CHECKs and partial indexes added by migration SQL.

## Key Business Invariants
Unique event code (permanent); tickets integer ≥ 1 and ≤ seats; no booking of started or deleted events; price snapshot; atomic book/cancel/add-seats; no overselling; owner-only cancel before start, exactly once; capacity (seats + Σ confirmed) changes only via add-seats and stays ≤ MAX_SEATS_PER_EVENT.

## Implemented (Phase 3 foundation, no business logic)
- Backend: `createApp(deps)` (helmet, JSON 10 kb, no CORS) / `server.ts` (env load via `process.loadEnvFile`, graceful shutdown); `config/env.ts` (Zod: NODE_ENV, PORT, DATABASE_URL); `shared/errors/AppError`; `shared/http/error-handler` (envelope; INVALID_JSON, PAYLOAD_TOO_LARGE, ROUTE_NOT_FOUND, generic 500); `shared/db/prisma.ts` (createPrismaClient with PrismaPg); `shared/health` (`GET /api/health` → 200 / 503 SERVICE_UNAVAILABLE); `shared/logger`.
- Module folders auth/users/events/inventory/bookings and shared/clock, shared/money exist as empty placeholders (.gitkeep). ESLint `no-restricted-imports` regex enforces imports via other modules' `index.js` (verified with a temporary violation).
- Prisma: schema (users, events, bookings, 3 enums), migration `20261210182618_init` incl. hand-written CHECK constraints; partial indexes via preview feature `partialIndexes` (so Prisma won't drop them; drift check produced an empty migration). Generated client in `backend/src/generated/prisma` (gitignored, `postinstall` regenerates).
- Frontend: app shell (AppLayout, HomePage placeholder, NotFoundPage, ApiStatus indicator), `api/client.ts` (same-origin fetch, envelope → data / ApiError incl. NETWORK_ERROR, UNEXPECTED_RESPONSE), `routes.tsx` shared by browser and memory routers; Vite proxy `/api` → `API_PROXY_TARGET` (default http://localhost:3000), port 5173 strict.
- README: initial setup and scripts; initial `## My AI Usage` section.

## Tests (actual results, 2026-12-11)
- Backend: 45/45 passing — unit 15 (env 11, error handler 4), integration 30 (app/HTTP 7, schema & constraints 23). Coverage: 95.7 % lines, 90.5 % branches.
- Frontend: 10/10 passing (API client 7, app shell 3). Coverage: 97.6 % lines.
- Typecheck, lint, Prettier, production build: pass in both packages. `prisma migrate status`: up to date.
- Pre-commit verification (2026-12-11): Compose reads backend/.env (password fingerprint identical in .env, resolved config and running container; Compose refuses to start without it); all `.env*` except `.env.example` ignored; integration tests exit 1 for the dev DB, a `*_test_copy` DB and an empty TEST_DATABASE_URL; a fresh empty database built only from the migration has all 11 CHECK constraints, both partial indexes and RESTRICT FKs, and the full integration suite passes on it; `npm audit` 0 vulnerabilities (backend, frontend, incl. `--omit=dev`); lockfile pins effect 3.22.6; `npm ci --dry-run` confirms lockfiles match.
- Manual smoke: compiled server `/api/health` 200; invalid DATABASE_URL → exit 1 without echoing values; backend + Vite together → `/api/health` 200 through the proxy.
- TDD cycles run (RED confirmed before GREEN): env config; HTTP foundation; schema constraints (backend); API client; app shell (frontend). Each red/green commit was re-verified in a clean worktree of that commit.

## Known Issues / notes
- Port 5173 is currently used by another local project of the developer; our Vite config uses `strictPort`, so `npm run dev` fails clearly while that runs (use `npx vite --port 5174` temporarily; same-origin proxy is unaffected).
- `partialIndexes` is a Prisma preview feature (documented in schema.prisma).
- One test expectation was corrected during GREEN: a 31-char event code is rejected by the varchar(30) length (SQLSTATE 22001) before the CHECK (commit `fcea514`).
- Phase 3 commits were created after review, in the order the work happened, with current timestamps (not backdated); Prettier formatting is folded into each file's first commit.

## Latest Git Commit
Phase 3 ends with `docs: record Phase 3 foundation status in engineering context` (see `git log`); Phase 3 starts at `d212cee`. Phase 2: `b036852`.

## AI session preservation
Claude Code transcripts: `~/.claude/projects/<encoded-dir>/<session-id>.jsonl`; current session `~/.claude/projects/<encoded-home-dir>/33a0636d-ce1d-4ab1-b790-5f070fc27382.jsonl`. Copy unchanged to `prompts/sessions/` after the session ends. ChatGPT exports: developer provides.

## Next Recommended Task
1. Developer reviews the Phase 3 commits.
2. Phase 4 — Authentication (register, login, me, logout, cookies, CSRF, rate limiting, admin seed).
