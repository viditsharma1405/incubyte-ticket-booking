# PHASE 6 — BOOKING ENGINE AND INVENTORY CONSISTENCY

This is the most important business-logic phase.

Act as a senior backend engineer designing a reliable ticket booking engine.

Prioritize correctness over implementation speed.

Read all existing architecture and business-rule documents.

Do not rewrite completed modules unnecessarily.

## 1. Booking implementation

Implement:

POST /api/events/:id/book

GET /api/bookings/me

The booking operation must:
- Authenticate the user.
- Verify event existence.
- Reject past events.
- Validate ticket quantity.
- Verify available inventory.
- Deduct inventory.
- Create a booking record.
- Preserve the booking-time ticket price.
- Calculate the correct total.
- Record timestamp.
- Set status to CONFIRMED.

## 2. Cancellation implementation

Implement:

POST /api/bookings/:id/cancel

Rules:
- Only the booking owner can cancel.
- Cancellation must happen before event start.
- Cancelled bookings cannot be cancelled again.
- Seats must be restored exactly once.
- Status must become CANCELLED.

## 3. Database transaction correctness

Implement atomic booking and cancellation.

Booking must never leave inventory deducted without a corresponding booking record.

Cancellation must never restore inventory without successfully changing the booking status.

Use appropriate Prisma transactions and PostgreSQL atomic operations.

Review isolation and locking behavior.

Do not assume that a transaction automatically prevents every concurrency problem.

## 4. Concurrency testing

Simulate multiple users booking limited inventory simultaneously.

Examples:

Scenario A:
Event has 10 seats.
Two users each request 7 tickets.

Expected:
Only one booking succeeds.

Scenario B:
Event has 1 seat.
Twenty concurrent users request 1 ticket.

Expected:
Exactly one successful booking.

Scenario C:
Two cancellation requests target the same booking simultaneously.

Expected:
Inventory is restored exactly once.

Also test:
- Transaction rollback.
- Database failure.
- Insufficient inventory.
- Booking after event start.
- Historical price preservation.
- Invalid quantities.
- Unauthorized cancellation.
- Duplicate cancellation.

Use actual PostgreSQL integration tests rather than relying exclusively on mocks.

## 5. Error handling

Return meaningful business errors and appropriate HTTP statuses.

Do not expose internal database errors.

## 6. Performance

Avoid unnecessary database queries.

Ensure transaction boundaries are small and appropriate.

Do not introduce Redis or microservices unless there is a demonstrated need.

## 7. Completion criteria

The booking engine must satisfy every business invariant.

All unit and integration tests pass.

Concurrency tests demonstrate that overselling is prevented.

Cancellation cannot inflate inventory.

Document transaction and concurrency decisions in docs/engineering-decisions.md.

Update docs/engineering-context.md.

Stop before frontend implementation and provide a detailed engineering review.