# Phase 10: V2 Architecture and Design (Design Only)

## Role

Act as a Senior Software Architect and Staff Engineer. Guide the development of Version 2 of my Event Ticket Booking System.

This phase is strictly for architecture, database design and technical planning. Do not implement anything.

## 1. First inspect the existing project

Read:
- CLAUDE.md
- README.md
- docs/engineering-context.md
- Existing architecture and database documentation.
- Current Prisma schema and migration history.
- Existing event, venue, booking, cancellation and authentication modules.
- Current API routes and response contracts.
- Existing test structure and testing conventions.
- Current Git status and recent commits.

The actual codebase is the source of truth. Do not assume older documentation accurately reflects the latest implementation.

Do not modify the development database. ISS-16 must remain untouched unless I explicitly approve a resolution.

## 2. Preserve all existing V1 functionality

Do not break or redesign:
- Registration and login.
- JWT authentication and secure cookies.
- CSRF and Origin validation.
- Admin and user permissions.
- Admins can browse, book, view their own bookings and cancel their own bookings.
- Event creation, editing, search and deletion.
- Venue management and venue scheduling restrictions.
- Existing single-price event model.
- Existing all-or-nothing booking cancellation.
- Booking ownership and inventory transaction guarantees.
- Existing API response conventions.
- Existing security, logging and rate limiting.

## 3. Approved V2 scope

Only three features are approved.

### A. Simple FIFO Waitlist

Requirements:
- Users can join the waitlist when an event is sold out.
- First person to join gets priority.
- Only one active waitlist entry per user per event.
- Users can view and leave their waitlist.
- When a customer cancels a booking, identify the next eligible waitlisted user.
- Send an email informing them that tickets are available.
- Give them a 30-minute notification opportunity to book.
- If they do not book within 30 minutes, notify the next eligible user.
- Tickets are NOT reserved for waitlisted users.
- Users must use the existing booking API to purchase tickets.
- If another customer purchases the tickets first, the waitlisted user receives the normal insufficient-inventory response.
- Handle duplicate notifications, concurrent cancellations and notification failures safely.
- Deleted or started events must not trigger new waitlist notifications.

The 30-minute period is not a reservation or exclusive booking right.

Keep this feature simple. Do not introduce temporary inventory reservations.

### B. Email Notifications using Resend

Use Resend as the approved email provider.

Required notifications:
- Booking confirmation.
- Booking cancellation confirmation.
- Waitlist availability notification.
- Event reminder 24 hours before.
- Event reminder 1 hour before.
- Event venue/date/time change notification.

Requirements:
- Emails must be sent asynchronously.
- Booking must succeed even if the email provider is temporarily unavailable.
- Use a durable notification outbox or an equivalent justified design.
- Implement retry handling with bounded attempts.
- Avoid duplicate logical notifications.
- Keep delivery history and failure information.
- Handle event rescheduling without sending stale reminders.
- Never log secrets, tokens or sensitive user data.

Inspect the existing architecture before proposing a background worker. Prefer a simple PostgreSQL-backed approach. Do not add Redis or microservices.

### C. Admin Analytics Dashboard

Design an admin-only analytics dashboard with:

- Total bookings.
- Total tickets sold.
- Gross booking value.
- Cancelled booking count.
- Cancellation rate.
- Net booking value after cancellations.
- Event-wise performance.
- Occupancy rate.
- Daily, weekly and monthly trends.
- Waitlist demand.

Important:
There is no payment gateway. Do not label booking value as actual collected revenue or refunds as money actually paid.

Attendance metrics should not be included unless the existing application already has reliable check-in data.

Use PostgreSQL aggregation queries initially. Do not add a separate analytics database.

Support date range, event and venue filters.

## 4. Database design

Inspect the actual schema and propose only necessary changes.

Consider:
- WAITLIST_ENTRIES.
- NOTIFICATION_OUTBOX.
- NOTIFICATION_LOGS or equivalent delivery attempts.

For each table explain:
- Columns and data types.
- Primary and foreign keys.
- Unique constraints.
- Check constraints.
- Indexes.
- Relationships.
- Deletion behaviour.

Explain:
- How FIFO selection works atomically.
- How the 30-minute notification window is tracked.
- How duplicate notifications are prevented.
- How pending notifications survive application restarts.
- How historical bookings remain unchanged.

Do not change the existing ticket inventory model or booking/cancellation schema unnecessarily.

## 5. API design

Propose exact methods, endpoints, request bodies, response bodies and error codes.

Potential endpoints:

Waitlist:
- POST /api/events/:id/waitlist
- GET /api/waitlist/me
- DELETE /api/waitlist/:id

Notifications:
- GET /api/notifications/me

Admin analytics:
- GET /api/admin/analytics/overview
- GET /api/admin/analytics/events
- GET /api/admin/analytics/trends
- GET /api/admin/analytics/waitlist

Follow existing API conventions and authorization rules.

Do not expose arbitrary email-sending endpoints.

## 6. Architecture

Explain:
- New module boundaries.
- Service ownership.
- How booking cancellation triggers waitlist processing.
- How notification jobs are persisted and processed.
- How the 30-minute notification opportunity is managed.
- How event reminders are scheduled.
- How analytics queries are separated from transactional logic.

Avoid circular dependencies.

## 7. Background worker

Propose a minimal, restart-safe worker for:
- Email delivery.
- Waitlist notification expiry.
- Event reminders.
- Failed email retries.

Do not rely exclusively on in-memory timers.

Explain how multiple worker instances avoid processing the same job simultaneously.

## 8. Testing strategy

Include unit, integration and E2E test plans.

Important waitlist tests:
- Joining and leaving.
- Duplicate active entries.
- FIFO selection.
- 30-minute expiry.
- Notifying the next user.
- Concurrent cancellation.
- Email failure.
- Event deletion or start.
- Normal booking race after notification.

Notification tests:
- Resend success and failure.
- Retry behaviour.
- Duplicate job processing.
- Worker restart.
- Reminder rescheduling.

Analytics tests:
- Booking counts.
- Ticket counts.
- Gross and net booking value.
- Cancellation calculations.
- Date filters.
- Venue and event filters.
- Deleted event history.
- Admin-only authorization.

Use real PostgreSQL integration tests for transaction guarantees.

## 9. Dependencies and configuration

Inspect existing dependencies.

Recommend only what is necessary.

Use the official Resend Node.js SDK if compatible with the current project.

Propose environment variables for:
- Resend API key.
- Sender email and name.
- Waitlist notification window.
- Reminder intervals.
- Retry limits.

Do not install anything or modify package files.

## 10. Migration strategy

Propose a safe migration sequence that:
- Preserves all existing events and bookings.
- Preserves the current single-price model.
- Preserves existing cancellation behaviour.
- Does not break current API clients.
- Works on a fresh database using migrations alone.

Explain rollback risks and data preservation.

Do not run migrations.

## 11. Required final report

Present:

1. Existing architecture findings.
2. Current database and module structure.
3. Proposed V2 architecture.
4. Proposed database schema.
5. Proposed API contracts.
6. Waitlist lifecycle and state transitions.
7. Notification worker and Resend integration.
8. Analytics definitions and calculations.
9. Migration strategy.
10. Dependencies and environment variables.
11. Testing strategy.
12. Security and concurrency considerations.
13. Risks and trade-offs.
14. Implementation milestones.

Identify conflicts between the existing implementation and this proposal.

## 12. Strict restrictions

This phase is DESIGN ONLY.

Do not:
- Write application code.
- Modify Prisma schema.
- Create or run migrations.
- Install dependencies.
- Change API routes.
- Modify tests.
- Change existing documentation.
- Modify development data.
- Resolve ISS-16.
- Change admin booking permissions.
- Commit or push.
- Deploy.

Wait for my explicit approval before implementation.

Act as a mentor: explain important engineering decisions and trade-offs rather than simply listing technologies.