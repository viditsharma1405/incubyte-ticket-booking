# PHASE 2 — SYSTEM ARCHITECTURE AND DATABASE DESIGN

Use the approved requirements from Phase 1.

Act as a senior software architect.

Do not implement business functionality yet.

## 1. Architecture

Design a modular monolith using Node.js, TypeScript and Express.

Identify modules:
- Authentication.
- Users.
- Events.
- Inventory.
- Bookings.

Explain the responsibility and boundaries of each module.

Define how modules communicate.

Avoid circular dependencies and direct cross-module database manipulation.

## 2. Architecture diagrams

Create:
- High-level architecture diagram.
- Backend component diagram.
- Booking sequence diagram.
- Cancellation sequence diagram.

Use Mermaid diagrams in Markdown.

## 3. Database design

Design the PostgreSQL schema.

Identify:
- Tables.
- Columns.
- Data types.
- Primary keys.
- Foreign keys.
- Relationships.
- Unique constraints.
- Check constraints.
- Indexes.
- Referential deletion behavior.

Design at minimum the User, Event and Booking entities.

Consider whether additional entities are genuinely necessary.

Explain how historical booking prices are preserved.

Define inventory invariants.

Explain how atomic booking and cancellation will work under concurrent requests.

## 4. API design

Define all required endpoints from the assessment.

For every endpoint specify:
- HTTP method.
- URL.
- Authentication requirement.
- Authorization requirement.
- Request body.
- Query parameters.
- Success response.
- Error responses.
- Validation rules.

Create a consistent API response and error convention.

## 5. SOLID and design patterns

Explain where SOLID principles will be applied.

Identify useful abstractions without overengineering.

Do not introduce design patterns merely to demonstrate their existence.

## 6. Engineering decision records

Create:

docs/architecture.md
docs/database-design.md
docs/api-design.md
docs/testing-strategy.md
docs/engineering-decisions.md

Create separate architecture decision records for important decisions.

Document alternatives and trade-offs.

## Completion criteria

The database and API designs must cover all approved requirements.

The booking architecture must prevent overselling.

The design must be understandable and implementable without unnecessary distributed infrastructure.

Update docs/engineering-context.md.

Stop and present the design for review. Do not start implementation.