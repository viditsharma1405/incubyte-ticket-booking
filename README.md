# Event Ticket Booking System

A full-stack event ticket booking application built for the Incubyte TDD kata (`docs/assignment.pdf`).
Users register, log in, browse and search upcoming events, book tickets and cancel their bookings;
administrators manage events and seat inventory.

> **Status:** project foundation (Phase 3). Authentication, events, booking and the full UI are built
> in later phases. This README grows with the project; screenshots and the test report are added at
> the end.

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Node.js (≥ 22.12), TypeScript, Express 5, Zod, Prisma 7 |
| Database | PostgreSQL 16 (Docker Compose, host port 5433) |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, React Router |
| Testing | Vitest, Supertest, React Testing Library (Playwright added later) |
| Quality | ESLint, Prettier, strict TypeScript |

Architecture and design decisions: `docs/architecture.md`, `docs/database-design.md`,
`docs/api-design.md`, `docs/testing-strategy.md`, `docs/engineering-decisions.md`.

## Repository layout

```
backend/    Express API (modular monolith), Prisma schema and migrations, Docker Compose for PostgreSQL
frontend/   React single-page application (Vite)
docs/       Assignment, requirements, architecture and decision records
prompts/    AI conversation history (see "My AI Usage")
screenshots/ Application screenshots (added at the end)
```

## Prerequisites

- Node.js 22.12 or newer, npm
- Docker (for the local PostgreSQL container), or your own PostgreSQL ≥ 14

## Local setup

### 1. Backend and database

```bash
cd backend
cp .env.example .env          # then replace every placeholder password in .env
npm install                   # also generates the Prisma client
npm run db:up                 # starts PostgreSQL 16 on localhost:5433 (creates the dev and _test databases)
npm run db:migrate:deploy     # applies the migrations to the development database
npm run dev                   # API on http://localhost:3000
```

Check it: `curl http://localhost:3000/api/health` → `{"data":{"status":"ok"}}`.

Using your own PostgreSQL instead of Docker: create two databases (for example `ticket_booking` and
`ticket_booking_test`) and point `DATABASE_URL` and `TEST_DATABASE_URL` in `backend/.env` at them.
The test database name **must** end in `_test`.

### 2. Frontend

```bash
cd frontend
npm install
npm run dev                   # http://localhost:5173
```

The Vite dev server proxies `/api` to the backend on port 3000, so the browser sees a single origin
(required by the cookie-based authentication design). Set `API_PROXY_TARGET` (see
`frontend/.env.example`) if the backend runs elsewhere.

## Scripts

| Backend (`cd backend`) | |
|---|---|
| `npm run dev` | Start the API with auto-reload |
| `npm run build` / `npm start` | Compile to `dist/` / run the compiled API |
| `npm test` | All tests (unit + integration; integration needs the database running) |
| `npm run test:unit` / `npm run test:integration` | One test level |
| `npm run test:coverage` | Tests with a coverage report |
| `npm run typecheck` / `npm run lint` / `npm run format:check` | Static checks |
| `npm run db:up` / `npm run db:down` | Start / stop the PostgreSQL container |
| `npm run db:migrate` | Create and apply a migration in development |
| `npm run db:migrate:deploy` / `npm run db:migrate:status` | Apply pending migrations / show status |

| Frontend (`cd frontend`) | |
|---|---|
| `npm run dev` | Start the dev server with the `/api` proxy |
| `npm run build` / `npm run preview` | Production build / serve the build locally |
| `npm test` / `npm run test:coverage` | Component and unit tests |
| `npm run typecheck` / `npm run lint` / `npm run format:check` | Static checks |

## My AI Usage

This project is built with **Claude Code** (Anthropic) as an AI pair programmer, working in reviewed
phases. For each phase I give written instructions (`prompts/phase-prompts/`); Claude Code proposes
the requirements, design or code, runs the tests and reports the results, and I review and approve
or correct the work before it is committed. Every AI-assisted commit carries the trailer
`Co-authored-by: Claude Code <AI@users.noreply.github.com>`. The complete, unedited AI session
exports are stored in `prompts/sessions/`.

A full account of how AI was used and my reflection on its impact will be added when the project is
complete.
