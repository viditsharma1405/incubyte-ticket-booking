# Engineering Context

## Project
Incubyte TDD Kata: Event Ticket Booking System. Spec: `docs/assignment.pdf` (authoritative). Project rules: `CLAUDE.md`.

## Current Status
- Current phase: between phases — Phase 2 not started (waiting for developer go-ahead)
- Completed phases: **Phase 1 — Requirement Analysis: reviewed and approved by the developer, 2026-12-10**
- Next phase: Phase 2 — Architecture & database design (`prompts/phase-prompts/phase-02-architecture.md`)

## Phase 1 outputs
- `docs/requirements.md` — FR/NFR/process requirements (source-tagged A/C/R) + traceability matrix
- `docs/business-rules.md` — BR-01…BR-18 + DB invariants
- `docs/edge-cases.md` — edge-case matrix per module (★ = mandatory tests)
- `docs/assumptions.md` — AMB-01…AMB-22; essential ones decided, others default accepted

## Approved decisions (2026-12-10)
- AMB-01: all event endpoints, including list and search, require a JWT.
- AMB-02: admins created only by an idempotent seed script from `ADMIN_EMAIL` / `ADMIN_PASSWORD` env vars; registration always creates USER.
- AMB-07: events are soft-deleted (`deletedAt`); booking history preserved; My Bookings flags removed events.
- AMB-17: AI commits end with two empty lines then `Co-authored-by: Claude Code <AI@users.noreply.github.com>`; only when AI actually contributed.
- AMB-22: `prompts/phase-prompts/` = hand-written phase prompts (moved); `prompts/sessions/` = unedited exports of every Claude Code and ChatGPT session.
- All other AMB items: documented defaults accepted.

## Technology Stack (from CLAUDE.md; nothing installed yet)
- Backend: Node.js, TypeScript, Express, Prisma, Zod
- Database: PostgreSQL
- Frontend: React, TypeScript, Tailwind CSS
- Testing: Vitest, Supertest, React Testing Library, Playwright

## Architecture Decisions
Modular monolith (CLAUDE.md). Details pending Phase 2.

## Database Design
Pending Phase 2. Required invariants: unique event code, seats ≥ 0, tickets ≥ 1, status enum, FKs, unique email, `events.deleted_at`.
Open for Phase 2: event-code uniqueness for soft-deleted events (BR-18); whether bookings of removed events remain cancellable.

## Implemented Modules
None. No application code exists.

## API Contracts (from assignment; payload details pending Phase 2)
- POST /api/auth/register, POST /api/auth/login (public)
- All others require JWT:
  - POST/GET /api/events, GET /api/events/search, PUT/DELETE /api/events/:id (create/update/delete admin only)
  - POST /api/events/:id/book `{tickets}`, POST /api/events/:id/add-seats `{seats}` (admin)
  - GET /api/bookings/me, POST /api/bookings/:id/cancel (owner only)

## Key Business Invariants
Unique event code; tickets integer ≥1 and ≤ seats; no booking of started events; price snapshot in totalPrice; booking + cancellation atomic, no overselling; only owner cancels, only before start, never twice; cancel restores seats once; events soft-deleted only.

## AI session preservation
- Claude Code transcripts: `~/.claude/projects/<encoded-dir>/<session-id>.jsonl`. Current session: `~/.claude/projects/<encoded-home-dir>/33a0636d-ce1d-4ab1-b790-5f070fc27382.jsonl`. Copy unchanged into `prompts/sessions/` after each session ends.
- ChatGPT sessions: developer must export them and save unchanged into `prompts/sessions/`.
- Redact only credentials, personal info (e.g. email addresses) and local paths.

## Tests
- Tests written: none. Tests executed: none (no code yet).

## Known Issues
- None. Git repository initialised 2026-12-10 (branch `main`).

## Latest Git Commit
First commit: `docs: add approved project requirements and planning` (see `git log`; a commit cannot contain its own hash).

## Next Recommended Task
1. Phase 2 — Architecture & database design, after developer approval.
