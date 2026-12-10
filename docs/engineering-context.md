# Engineering Context

## Project
Incubyte TDD Kata: Event Ticket Booking System. Spec: `docs/assignment.pdf` (authoritative). Project rules: `CLAUDE.md`.

## Current Status
- Current phase: between phases — Phase 3 not started (waiting for developer go-ahead)
- Completed phases: Phase 1 — Requirement Analysis (approved 2026-12-10); **Phase 2 — Architecture & database design (reviewed and approved 2026-12-10; all ADR-001…015 Accepted)**
- Next phase: Phase 3 — Foundation (`prompts/phase-prompts/phase-03-foundation.md`)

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

## Technology Stack (nothing installed yet)
- Backend: Node.js ≥ 22 (dev machine: 25), TypeScript, Express 5, Prisma, Zod, jsonwebtoken, bcryptjs, helmet, cookie-parser, express-rate-limit (no cors)
- Database: PostgreSQL 16 via Docker Compose on host port 5433 (local PG14 occupies 5432)
- Frontend: React, TypeScript, Tailwind, Vite (dev proxy `/api`), React Router
- Testing: Vitest, Supertest, React Testing Library, Playwright

## Database Design
- `users`(id, name, email unique lowercase, password_hash, role user|admin, timestamps)
- `events`(id, code unique incl. deleted, name, venue, category enum, starts_at, ticket_price numeric(10,2) ≥ 0, seats_available int 0..1e9, timestamps, deleted_at)
- `bookings`(id, user_id FK RESTRICT, event_id FK RESTRICT, tickets 1..1e6, unit_price numeric(10,2), total_price numeric(16,2) = unit_price × tickets, status confirmed|cancelled, booked_at, cancelled_at iff cancelled)
- CHECKs and partial indexes added by migration SQL.

## Key Business Invariants
Unique event code (permanent); tickets integer ≥ 1 and ≤ seats; no booking of started or deleted events; price snapshot; atomic book/cancel/add-seats; no overselling; owner-only cancel before start, exactly once; capacity (seats + Σ confirmed) changes only via add-seats and stays ≤ MAX_SEATS_PER_EVENT.

## Implemented Modules
None. No application code exists.

## Tests
None written or executed (no code yet). Strategy in `testing-strategy.md`.

## Known Issues
- None. Phase 1 edge cases updated to cookie auth (EC-AUTH-10, EC-MW-01/02/08, new EC-MW-09/10, EC-X-06) and resolved "decide in Phase 2" notes; assessment requirement lines unchanged.

## Latest Git Commit
Phase 2 commit: `docs: add approved architecture, database, API and testing design` (see `git log`; a commit cannot contain its own hash). Previous: `7c21845` docs: add approved project requirements and planning.

## AI session preservation
Claude Code transcripts: `~/.claude/projects/<encoded-dir>/<session-id>.jsonl`; current session `~/.claude/projects/<encoded-home-dir>/33a0636d-ce1d-4ab1-b790-5f070fc27382.jsonl`. Copy unchanged to `prompts/sessions/` after the session ends. ChatGPT exports: developer provides.

## Next Recommended Task
1. Phase 3 — Foundation, after developer go-ahead.
