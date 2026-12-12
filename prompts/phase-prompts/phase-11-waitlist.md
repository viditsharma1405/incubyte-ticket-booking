# Phase 11 — Waitlist Implementation

## Role

Act as a senior backend and full-stack engineer. Implement Phase 11 of the Incubyte Event Ticket Booking System. Follow the existing repository architecture, engineering decisions, coding conventions and testing standards.

Work incrementally. Explain important engineering decisions and do not skip tests or phases of implementation.

## Mandatory context

Before doing anything, read:

1. `CLAUDE.md`
2. `docs/engineering-context.md`
3. All relevant architecture, database, API, business-rule, edge-case and testing documents.
4. The approved Phase 10 architecture report and the relevant Phase 11 planning prompt/context.

Inspect the actual repository and current Git history. Do not assume the repository matches an earlier description.

## Scope

Implement **Phase 11 — Waitlist**, including:

- FIFO waitlist.
- One customer notification at a time per event.
- A 30-minute notification window, capped at event start.
- No seat reservation or inventory hold.
- Durable wake-up processing.
- Transactional notification outbox.
- Retry and lease handling.
- Actual email delivery through Resend.
- In-process background worker.
- Waitlist backend APIs.
- Waitlist frontend functionality.
- Comprehensive automated tests.

Do not implement Phase 12 or Phase 13.

## Non-negotiable product decisions

1. Admins cannot book tickets. Preserve the existing booking route's user-only authorization, frontend checks and tests. Do not change AMB-18.
2. Admins may join, view and leave waitlists.
3. Admin waitlist entries are never notified and never block customer FIFO selection.
4. FIFO applies to normal user accounts only.
5. A notification is not a reservation. Seats remain publicly available.
6. The notified user must use the existing booking API. If seats are gone, the normal insufficient-seats response applies.
7. Only one customer is notified at a time per event.
8. The next customer is notified after the previous customer's window expires, they leave, or they successfully book.
9. The window lasts 30 minutes or until the event starts, whichever comes first.
10. Expired, left, booked and closed entries are final. Rejoining creates a new entry at the back.
11. Admin add-seats and customer cancellations must trigger waitlist processing.
12. Email failures must never break booking, cancellation or inventory operations.
13. Do not change existing V1 API contracts or business rules.

## Step 1 — Planning documentation

Before implementation:

- Update the planning documents identified in the approved Phase 10 report.
- Add the agreed ADRs and assumptions.
- Update requirements, API design, database design, architecture, business rules, edge cases, testing strategy and engineering context.
- Update traceability and issue tracking where appropriate.
- Record the Resend-in-Phase-11 decision.
- Preserve existing V1 decisions and history.

Review the documentation for contradictions and consistency.

Commit the documentation separately with an appropriate conventional commit message and the required Claude Code co-author trailer.

## Step 2 — Test-first implementation

Follow Red → Green → Refactor.

For each feature:

1. Write failing tests first.
2. Run them and confirm the expected failure.
3. Implement the smallest correct solution.
4. Run the tests and confirm they pass.
5. Refactor without changing behaviour.
6. Run relevant regression tests.
7. Commit meaningful, focused changes.

Do not write the entire feature before testing it.

## Step 3 — Database and waitlist state

Implement the Phase 11 schema from the approved architecture:

- `waitlist_entries`
- `waitlist_wakeups`
- `notification_outbox`
- `notification_attempts`

Preserve the specified constraints, indexes, foreign keys and timestamp semantics.

Important guarantees:

- One active entry per user per event.
- At most one notified entry per event.
- Durable FIFO sequence.
- Durable wake-up signals.
- Notification attempts are recorded.
- No notification or expiry operation changes event inventory.

Use migrations compatible with both a fresh database and an existing V1 database.

## Step 4 — Waitlist business logic

Implement:

- Join waitlist.
- Leave waitlist.
- List the current user's waitlist entries.
- Calculate customer queue positions.
- Process the next eligible customer.
- Expire notification windows.
- Close entries for deleted or started events.

The processing function must operate while holding the event row lock.

Select the earliest waiting entry whose owner's current database role is `user`. Do not select admins.

For admins:
- `position` must be null.
- `notificationEligible` must be false.
- Display a clear explanation that admin accounts cannot book and will not receive ticket-availability notifications.

Use the existing injectable application clock.

## Step 5 — Transaction integration

Add hooks to the existing modules without changing their public V1 behaviour.

Integrate waitlist wake-ups into:

- Successful customer bookings.
- Successful cancellations.
- Admin add-seats operations.

All related writes must occur in the same transaction as the operation that caused them.

Preserve the established lock order:

`event → booking → waitlist entry → wake-up/outbox writes`

A rollback must discard all related hook writes.

Do not make network calls inside database transactions.

## Step 6 — Background worker

Implement the worker as an independent module with a clear interface:

`createWorker(deps) → { start(), stop(), tick() }`

It should process:

1. Notification-window expiry.
2. Closing entries for deleted or started events.
3. Durable waitlist wake-ups.
4. Outbox email delivery.

Requirements:

- No overlapping ticks.
- Bounded batches.
- Graceful shutdown.
- Crash recovery through leases.
- Safe operation with multiple worker instances.
- Use `FOR UPDATE SKIP LOCKED` and conditional updates as designed.
- Respect the existing database pool and bounded database timeouts.
- Worker failures must not crash or block API requests.

## Step 7 — Resend email delivery

**Phase 11 must include actual Resend integration.**

Implement:

- A provider-neutral `EmailSender` interface.
- A Resend adapter.
- A log sender for local development and automated tests.
- Configuration validation.
- Waitlist availability email template.
- Provider idempotency using the outbox UUID.
- Bounded request timeout.
- Retry with exponential backoff and jitter.
- Permanent versus retryable error classification.
- Attempt history and safe structured logging.

Never log API keys, email contents or sensitive personal information.

Use environment variables for Resend configuration. Never commit secrets.

Automated tests must stub the provider. Do not send real emails during tests.

Before sending, recheck that the entry is still notified, the window is still valid, the account is still a normal user and the event is still bookable.

A failed email must not extend the notification window.

## Step 8 — API

Implement the approved endpoints:

- `POST /api/events/:id/waitlist`
- `GET /api/waitlist/me`
- `DELETE /api/waitlist/:id`

Preserve:

- Existing response envelope.
- Existing authentication, CSRF, Origin and authorization conventions.
- Ownership checks.
- Validation and error handling.
- Consistent HTTP status codes.

Admins can join, view and leave waitlists. They cannot book and must never receive availability notifications.

Do not add email-sending endpoints.

## Step 9 — Frontend

Implement:

- Join-waitlist action for sold-out events.
- My Waitlist view.
- Customer queue position.
- Notification-window status and expiry time.
- Leave-waitlist action.
- Clear admin-specific messaging.
- Loading, error and empty states.
- Responsive layout consistent with the existing application.

Never display a booking button to admins.

Do not imply that seats are reserved for notified customers.

## Step 10 — Required tests

Use real PostgreSQL for transaction and concurrency guarantees.

At minimum, test:

### Admin behaviour
- Admin joins before a customer.
- Customer is notified while admin remains waiting.
- Multiple admins at the front do not block FIFO.
- Admin position is null.
- Admin can leave their own entry.
- Another account cannot leave that entry.
- Admin booking still returns 403.
- No admin entry ever produces an availability email.

### Waitlist behaviour
- FIFO across customers.
- Three released tickets still notify only one customer.
- Successful booking triggers the next customer.
- Expiry at exactly 30 minutes triggers the next customer.
- Leaving during a notification window triggers the next customer.
- No notification when inventory is zero.
- Deleted or started events close active entries.
- Expiry does not change inventory.
- A notified user who loses the race to book receives the normal insufficient-seats response.
- Window is capped at event start.
- Admin add-seats triggers processing.

### Concurrency
- Parallel joins do not create duplicate active entries.
- Concurrent cancellations, add-seats and expiry processing never create multiple notified entries.
- Joining during cancellation does not miss a wake-up.
- Multiple workers do not process a wake-up twice.
- Booking and expiry racing for the same entry produce one valid final result.

### Outbox and email
- Successful delivery.
- Retryable failures.
- Permanent failures.
- Attempt limit.
- Lease recovery after worker crash.
- Expired notification windows are skipped.
- Email failure never affects booking or cancellation.
- Resend adapter is tested with a stub, not a real provider.

Keep all existing V1 tests passing.

## Step 11 — Verification

Run and report:

- Backend tests and coverage.
- Frontend tests and coverage.
- Playwright tests.
- TypeScript checks.
- Lint.
- Formatting checks.
- Production builds.
- Database migration verification.
- Dependency/security audit.
- Clean-clone verification where practical.

Investigate failures rather than suppressing tests or weakening assertions.

## Step 12 — Git and session records

- Use meaningful conventional commits.
- Every AI-assisted commit must include exactly two blank lines before the Claude Code co-author trailer:

`Co-authored-by: Claude Code <AI@users.noreply.github.com>`

- Do not rewrite existing Git history.
- Do not push to GitHub.
- Do not deploy.
- Do not commit secrets, `.env` files or generated test artifacts.
- Preserve the requirement to export the complete Claude Code session transcript into `prompts/sessions/` after the session.

## Final report

At completion, report:

1. Features implemented.
2. Architecture and engineering decisions.
3. Database migrations.
4. API endpoints.
5. Frontend changes.
6. Tests added and their results.
7. Coverage and verification results.
8. Git commits.
9. Known limitations and unresolved issues.
10. Any deviation from the approved Phase 10 design.

Do not claim a test or check passed unless it was actually run.

**Work phase by phase. Do not silently expand scope. If a design contradiction or important ambiguity appears, stop and ask for approval rather than inventing a decision.**