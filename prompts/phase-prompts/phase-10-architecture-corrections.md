# Phase 10 — Architecture Corrections and Finalization

Read the following files before proceeding:

- `CLAUDE.md`
- `docs/engineering-context.md`
- `prompts/phase-prompts/phase-10-v2-architecture.md`
- The existing Phase 10 architecture report and all relevant current source files, database schema, migrations, tests, and engineering decisions.

This is a **design-only correction task**. Do not modify application code, database schemas, migrations, dependencies, configuration, or databases. Do not implement Phase 11 features.

## 1. Confirmed product decisions

These decisions are final and must be reflected consistently throughout the architecture:

1. **Admins can join waitlists.** Admins are also customers, consistent with the existing approved decision AMB-18. An admin can browse events, book tickets, view their bookings, cancel their own bookings, and join/leave waitlists. Do not impose a user-only restriction on waitlist endpoints or services.
2. **Admin add-seats triggers waitlist notifications.** When an admin increases an event's available seats, the system should trigger the same waitlist notification process used when cancellations make tickets available.
3. **No legacy booking reminders at V2 launch.** Do not send 24-hour or 1-hour reminders for bookings that already existed before the V2 notification feature goes live. Reminders should apply only to bookings created after the V2 notification system is enabled.
4. **Worker runs inside the API process initially.** Design the worker as a separate module with a clean interface so it can be extracted into a separate process later. For the initial deployment, start and stop it with the API server.

## 2. Correct the waitlist terminology and behavior

The product requirement is a simple FIFO waitlist with notifications, **not a ticket reservation or offer system**.

- Do not reserve, hold, lock, or temporarily allocate tickets for a notified user.
- Available tickets remain publicly bookable through the existing booking API.
- A waitlist notification only informs the next eligible person that tickets are available.
- The notified user must use the normal booking flow.
- If that person does not book within 30 minutes, their notification window expires and the next eligible person is notified if tickets remain available.
- Use terminology such as `notified`, `notification window`, and `notification expires at`.
- Avoid names such as `offer`, `offerExpiresAt`, `offerNext`, `ticketsHeld`, or `waitlist_offer` where they imply reserved inventory.
- Rename proposed statuses, columns, methods, event kinds, API response fields, and analytics metrics consistently.
- Make it explicit that expiry does not change event inventory.

## 3. Waitlist notification sequencing

Specify the exact transactional and concurrency behavior.

- FIFO ordering must be deterministic and durable.
- Only one person per event should have an active 30-minute notification window at a time.
- A notification window lasts 30 minutes from the persisted notification time.
- If the notified user books the event during the window, mark their active waitlist entry as booked.
- If the user does not book before expiry, mark the entry expired and notify the next eligible person if tickets are still available.
- If the user leaves the waitlist during an active notification window, close their entry and advance to the next eligible person if appropriate.
- If tickets are no longer available, do not notify anyone.
- If the event has started or has been soft-deleted, do not send new waitlist notifications.
- If multiple tickets become available, do not notify multiple people simultaneously. Notify one person at a time, following FIFO. Explain how the process continues after that person's booking or expiry.
- Ensure that concurrent booking, cancellation, add-seats, waitlist joining, and worker expiry cannot create duplicate active notifications or violate FIFO.
- Keep the existing event-row-first lock order wherever inventory and waitlist state are modified.
- Do not decrement inventory or create a temporary reservation when notifying someone.
- Define behavior when an email fails but the notification window has already started. The database state and retry behavior must remain understandable and consistent.

## 4. Admin add-seats integration

Admin add-seats must trigger waitlist processing.

Design the integration so that:

- The existing inventory transaction remains authoritative.
- The seat increase and the durable waitlist-processing signal are atomic, or an equally reliable design is justified.
- The waitlist notification is not sent synchronously inside the API request.
- The notification worker processes the resulting signal.
- Repeated or concurrent add-seats requests cannot cause duplicate active notification windows.
- If there are no eligible waitlist users, the added seats remain publicly available.

Explain the exact transaction and lock sequence.

## 5. Booking and cancellation hooks

Review the proposed booking hooks and ensure the final design handles:

- A user booking while on the waitlist.
- A notified user booking through the ordinary booking API.
- A user booking without being on the waitlist.
- A cancellation releasing one or more tickets.
- Admin users booking as customers.
- Duplicate booking/cancellation requests and transaction rollback.

The booking transaction must not depend on email provider availability.

## 6. Notifications and legacy booking cutoff

Keep the planned notification types:

- Booking confirmation.
- Cancellation confirmation.
- Waitlist availability notification.
- 24-hour event reminder.
- 1-hour event reminder.
- Event venue/date/time change notification.

Apply the following cutoff rule:

- Store a clear V2 notification activation timestamp or equivalent durable configuration.
- Only bookings created at or after that activation point are eligible for event reminders.
- Existing bookings from before V2 activation must never receive retroactive reminders.
- Define precise behavior for bookings created around activation and for reminders whose scheduled time has already passed.
- Do not create reminder emails for cancelled bookings or removed events.
- Ensure reminders are idempotent and deduplicated.

Booking confirmations and cancellation confirmations are triggered by new actions after V2 activation; the no-legacy-reminder rule does not suppress confirmations for new booking/cancellation actions.

## 7. Worker architecture

Retain the decision to run the worker inside the API process initially.

Specify:

- Startup and shutdown integration in `server.ts`.
- Whether the worker starts only after successful database/config initialization.
- Prevention of overlapping ticks within one process.
- Safe behavior if multiple API instances are eventually deployed.
- Durable job claiming and lease recovery after crashes.
- Bounded DB work and email sending.
- Retry classification and backoff.
- Graceful shutdown within the existing shutdown budget.
- Behavior if Resend is unavailable.
- How worker failures are logged without crashing the API.
- How to extract the worker into a separate process later without redesigning the business logic.

The worker must not block booking, cancellation, or add-seats API requests.

## 8. Analytics corrections

Remove any metric that implies inventory is held or reserved.

In particular:

- Remove `ticketsHeld` and equivalent metrics.
- Do not report waitlist notifications as ticket reservations.
- Retain gross booking value, cancelled booking value, and net booking value as booking-value metrics, not money collected or refunds paid.
- Do not introduce attendance metrics because the system has no check-in feature.
- Preserve historical analytics for soft-deleted events.
- Clearly define the time basis for bookings, cancellations, and trends. Avoid mixing booking-date and cancellation-date cohorts without labeling them.
- Ensure metrics distinguish booking counts from ticket counts.

## 9. API authorization and consistency

Review all proposed Phase 11–13 API endpoints.

- Admins and normal users can access their own waitlist and notification records.
- Admin-only analytics and event-management operations remain protected.
- Admins can join and leave waitlists.
- Do not weaken the existing authentication, CSRF, Origin, ownership, or role checks.
- Keep the existing `{ data }` and `{ error }` response envelope.
- Clearly define status codes and validation behavior.
- Avoid exposing email provider errors, internal payloads, or sensitive data in API responses.

## 10. Final design report

Update the Phase 10 architecture report and relevant planning documentation as needed, but do not modify implementation files.

The revised report must include:

1. Confirmed product decisions.
2. Final module boundaries and dependency direction.
3. Final database tables, columns, indexes, constraints, and foreign keys.
4. Exact waitlist state machine.
5. Exact booking/cancellation/add-seats transaction and lock sequences.
6. Notification outbox and retry lifecycle.
7. Reminder activation cutoff behavior.
8. Worker lifecycle and deployment model.
9. API endpoint specifications and authorization matrix.
10. Analytics definitions and date semantics.
11. Test strategy, including real PostgreSQL concurrency tests.
12. Updated assumptions, edge cases, ADRs, and issue traceability.
13. Remaining unresolved decisions and accepted limitations.

Cross-check the revised design against the original assessment and all existing approved decisions. Do not silently change V1 behavior.

At the end, provide a concise list of every document changed and every decision that still needs my approval.

**Stop after producing the revised design report. Do not implement Phase 11 or make any code/database changes. Wait for my approval.**