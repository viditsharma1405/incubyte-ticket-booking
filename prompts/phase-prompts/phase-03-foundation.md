# PHASE 3 — PROJECT FOUNDATION

Implement the project foundation using the approved Phase 1 requirements and Phase 2 architecture.

Before changing anything, inspect the workspace and existing Git history.

## 1. Repository structure

Initialize a fresh repository if one does not already exist.

Create:

backend/
frontend/
docs/
prompts/
screenshots/

Keep the original assignment PDF under docs/assignment.pdf.

## 2. Backend setup

Configure:
- Node.js.
- TypeScript.
- Express.
- Prisma.
- PostgreSQL.
- Zod.
- ESLint.
- Prettier.
- Vitest.
- Supertest.

Create the approved modular folder structure.

Separate application initialization from server startup.

## 3. Frontend setup

Initialize React with Vite and TypeScript.

Configure:
- Tailwind CSS.
- React Router.
- API client structure.
- ESLint.
- Prettier.

Do not build application pages yet.

## 4. Database setup

Configure Prisma and PostgreSQL.

Implement the approved database schema.

Create the initial migration.

Verify that migrations can be applied.

Provide `.env.example` without actual credentials.

## 5. Infrastructure

Create Docker Compose for local PostgreSQL development if appropriate.

Add scripts for:
- Development.
- Production build.
- Type checking.
- Linting.
- Unit testing.
- Integration testing.
- Database migrations.

## 6. Foundation tests

Verify:
- Express application starts.
- Health endpoint works.
- Database connection works.
- Prisma client works.
- Frontend starts.
- TypeScript compilation works.
- Test runner works.

Write tests before implementing meaningful application behavior.

## 7. Git

Make genuine, meaningful commits.

Include the required AI co-author trailer for AI-assisted commits.

## Deliverables

A working development environment with backend, frontend and database configured.

Update README with initial setup instructions.

Update docs/engineering-context.md.

Do not start authentication or business functionality.

Run all foundation checks and report actual results.