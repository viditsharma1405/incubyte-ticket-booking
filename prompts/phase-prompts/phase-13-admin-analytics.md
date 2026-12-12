# Phase 13 — Admin Analytics Implementation

## 1. Role and objective

Act as a senior full-stack engineer working on the Incubyte Event Ticket Booking System.

Implement Phase 13: Admin Analytics.

Before implementation, inspect the actual repository and understand its current architecture, database schema, API conventions, frontend structure, testing setup and engineering decisions.

This phase must integrate with the existing V1 and Phase 11 implementation.

## 2. Mandatory context

Read:

1. `CLAUDE.md`
2. `docs/engineering-context.md`
3. `docs/architecture.md`
4. `docs/database-design.md`
5. `docs/api-design.md`
6. `docs/business-rules.md`
7. `docs/assumptions.md`
8. `docs/engineering-decisions.md`
9. `docs/testing-strategy.md`
10. `docs/requirements.md`
11. `docs/edge-cases.md`
12. The Phase 10 architecture decisions and Phase 11 implementation documentation.

Inspect the actual Git history and existing implementation before making changes.

## 3. Scope

Implement the admin analytics functionality:

- Analytics overview.
- Event-wise performance.
- Booking and cancellation trends.
- Waitlist demand analytics.
- Date-range filtering.
- Event and venue filters.
- Admin-only backend endpoints.
- Responsive frontend analytics dashboard.
- Database indexes where justified.
- Comprehensive automated tests.

This is an analytics-only phase.

Do not implement Phase 12 Notifications. Phase 12 has been intentionally skipped.

Do not introduce booking confirmations, cancellation emails, reminders, event-change emails or notification history.

## 4. Important business definitions

These definitions are mandatory.

### 4.1 Timezone

All analytics date calculations use:

`Asia/Kolkata`

Date ranges are inclusive by India calendar day.

For example, a request from `2026-12-01` to `2026-12-10` includes the entire Indian calendar day on December 10.

Use correct timezone-aware SQL boundaries. Avoid converting timestamps to dates in a way that prevents index usage unnecessarily.

### 4.2 Money terminology

The application has no payment gateway.

Therefore:

- Use the term **booking value**.
- Do not call booking value revenue.
- Do not claim that money was collected.
- Do not report refunds or money paid back.
- All monetary totals must use the existing exact decimal/money handling conventions.
- Return monetary values as two-decimal strings.

### 4.3 Bookings made

Use `booked_at` as the time basis.

For bookings created within the selected range, calculate:

- Number of bookings.
- Number of tickets.
- Gross booking value.
- Later-cancelled bookings, tickets and value.
- Still-confirmed bookings, tickets and value.
- Cancellation rate.

The status is evaluated as of the time the analytics query runs.

**Net booking value** means:

Gross booking value minus the value of subsequently cancelled bookings within the same booking cohort.

Do not subtract cancellations from unrelated booking cohorts.

### 4.4 Cancellations made

Use `cancelled_at` as the time basis.

Calculate separately:

- Number of cancellations.
- Number of cancelled tickets.
- Cancelled booking value.

Do not subtract these figures again from the bookings-made cohort.

### 4.5 Event performance

For each event, report:

- Event identity and details.
- Booking count within the selected period.
- Tickets booked within the selected period.
- Gross booking value within the selected period.
- Cancelled booking count and value within that booking cohort.
- Currently confirmed tickets.
- Current capacity.
- Occupancy percentage.
- Whether the event has been removed.

Capacity is calculated as:

`seats_available + currently confirmed tickets`

Occupancy is:

`currently confirmed tickets / current capacity × 100`

Handle zero capacity safely.

Include removed events in historical analytics and identify them as removed.

### 4.6 Trends

Support:

- Daily.
- Weekly, starting Monday.
- Monthly.

Return zero-filled buckets for periods with no activity.

Provide separate series:

- Bookings made, based on `booked_at`.
- Cancellations made, based on `cancelled_at`.

Do not combine these into a misleading net figure per bucket.

### 4.7 Waitlist analytics

Use the existing Phase 11 waitlist and notification outbox tables.

Calculate:

- Customer waitlist entries joined.
- Availability notifications sent.
- Customers who booked after notification.
- Notification windows expired.
- Customers currently waiting.
- Admin waitlist entries joined, reported separately.

Admin entries must not be included in customer queue demand or conversion.

Conversion:

`Customers booked after notification / Availability notifications sent × 100`

Handle zero denominators safely.

Do not include notification types from the skipped Phase 12.

## 5. Backend API

Implement these admin-only endpoints:

1. `GET /api/admin/analytics/overview`
2. `GET /api/admin/analytics/events`
3. `GET /api/admin/analytics/trends`
4. `GET /api/admin/analytics/waitlist`

Support appropriate query parameters:

- `from`
- `to`
- `eventId`
- `venueId`
- `granularity` for trends

Use sensible defaults:

- Last 30 days when dates are omitted.
- Maximum date range controlled by `ANALYTICS_MAX_RANGE_DAYS`.
- Daily, weekly and monthly trend granularity.

Validate every query parameter using the existing Zod conventions.

Invalid values must return the existing standard validation error response.

Preserve:

- `{data}` and `{error}` response envelopes.
- Existing authentication and CSRF conventions.
- Existing admin authorization.
- Existing error handling and status codes.

Unauthenticated users must receive 401.

Authenticated normal users must receive 403.

Admins must receive 200 for valid queries.

Do not expose analytics to ordinary users.

## 6. Analytics module architecture

Create a dedicated analytics module.

Follow the existing architecture and dependency direction.

Use:

Routes → Controllers → Services → Repositories

Requirements:

- Analytics must be read-only.
- It must not modify bookings, events, inventory or waitlist records.
- Use parameterized SQL.
- Avoid SQL injection.
- Use database aggregation rather than loading all bookings into application memory.
- Avoid N+1 queries.
- Reuse existing database and money utilities where appropriate.
- Do not import unrelated business modules unnecessarily.
- Use the existing database timeout and pool configuration.
- Ensure all queries are efficient for realistic datasets.

Do not introduce Redis, microservices, a separate analytics database or unnecessary dependencies.

## 7. Database indexes

Inspect the actual query patterns before adding indexes.

Add only indexes that materially improve analytics performance.

The Phase 10 design proposed:

`bookings_booked_at_idx (booked_at)`

Consider whether additional indexes on `cancelled_at`, waitlist timestamps or event filtering are justified.

Do not add indexes blindly.

Use a migration that:

- Works on an existing V1 + Phase 11 database.
- Works on a fresh database from all migrations.
- Does not modify existing business data.
- Can be verified for schema drift.

## 8. Frontend analytics dashboard

Create a professional, responsive admin analytics dashboard consistent with the existing application.

The dashboard should include:

### Overview cards

- Total bookings made.
- Tickets booked.
- Gross booking value.
- Net booking value.
- Cancellation rate.
- Currently confirmed tickets.

### Event performance

Provide a table showing:

- Event name.
- Venue.
- Event date.
- Bookings.
- Tickets sold.
- Booking value.
- Confirmed tickets.
- Capacity.
- Occupancy.
- Event status.

Support sorting or filtering where appropriate.

### Trends

Display daily, weekly and monthly booking/cancellation trends.

Use readable charts with clear labels and legends.

### Waitlist analytics

Display:

- Customer waitlist demand.
- Availability notifications sent.
- Successful bookings after notification.
- Expired notification windows.
- Current waiting entries.
- Conversion percentage.
- Admin entries separately.

### Filters

Provide:

- Start date.
- End date.
- Event filter.
- Venue filter.
- Trend granularity.

All dashboard sections must update consistently when filters change.

### UI states

Implement:

- Loading states.
- Empty states.
- Error states with retry.
- Responsive desktop, tablet and mobile layouts.
- Clear date-range labels.
- INR formatting.

Do not show fake analytics or hardcoded sample data in the production dashboard.

Only admins should see the analytics navigation item and page.

## 9. TDD and testing requirements

Follow Red → Green → Refactor.

For each major feature:

1. Write tests first.
2. Run them and confirm the expected failure.
3. Implement the feature.
4. Confirm the tests pass.
5. Refactor.
6. Run regression tests.

Use real PostgreSQL for integration tests.

### Backend tests

Test:

- Authentication and admin authorization.
- Default date range.
- Inclusive IST date boundaries.
- IST midnight boundary.
- Invalid date ranges.
- Maximum allowed date range.
- Event and venue filters.
- Booking counts versus ticket counts.
- Gross booking value.
- Later cancellations within the booking cohort.
- Net booking value.
- Cancellations by `cancelled_at`.
- Cancellation rate.
- Removed events.
- Occupancy after add-seats.
- Zero capacity.
- Daily, weekly and monthly trends.
- Monday-based weekly buckets.
- Zero-filled periods.
- Customer-only waitlist analytics.
- Admin waitlist entries reported separately.
- Zero-denominator conversion.
- 401, 403 and 200 authorization behaviour.

Use hand-calculated fixtures and verify exact expected results.

### Frontend tests

Test:

- Dashboard rendering.
- Overview cards.
- Filters.
- Chart data.
- Event performance table.
- Waitlist metrics.
- Loading and empty states.
- Error and retry behaviour.
- Admin-only visibility.
- Responsive behaviour where supported.

### Playwright

Add realistic end-to-end coverage for:

- Admin opens analytics.
- Date filter changes results.
- Event filter works.
- Trends switch between daily, weekly and monthly.
- Normal users cannot access analytics.
- Empty analytics state renders correctly.

Keep all existing V1 and Phase 11 tests passing.

## 10. Performance and correctness

- Use database-side aggregation.
- Use parameterized queries.
- Avoid loading entire booking tables.
- Avoid unnecessary repeated queries.
- Check query plans for important analytics queries when practical.
- Use indexes appropriately.
- Preserve exact money calculations.
- Avoid timezone boundary errors.
- Never mix bookings-made and cancellations-made time bases.
- Do not fabricate attendance, payment or revenue metrics.

## 11. Documentation and traceability

At the beginning of this phase:

- Record that Phase 12 Notifications was intentionally skipped.
- Keep Phase 13 as the original phase number.
- Update the engineering context and phase plan.
- Add analytics requirements and API definitions.
- Update database design and testing strategy.
- Add the agreed analytics ADR and definitions.
- Update edge cases and issue tracking.

Record explicitly that the dashboard uses booking value, not revenue or collected money.

Do not document skipped Phase 12 functionality as implemented.

## 12. Git workflow

- Use meaningful conventional commits.
- Keep commits focused.
- Preserve Git history.
- Every AI-assisted commit must have exactly two blank lines before:

`Co-authored-by: Claude Code <AI@users.noreply.github.com>`

- Do not commit `.env`, API keys, secrets, test artifacts or temporary databases.
- Do not push to GitHub.
- Do not deploy.

## 13. Final verification

At completion, run the relevant checks:

- Backend tests and coverage.
- Frontend tests and coverage.
- Playwright.
- TypeScript checks.
- ESLint.
- Prettier.
- Documentation formatting.
- Production builds.
- Migration verification.
- npm audit.

Verify the exact final HEAD on a clean clone when practical.

Do not claim a check passed unless it was actually executed.

## 14. Scope boundaries

Do not implement:

- Phase 12 notifications.
- Booking confirmation emails.
- Cancellation confirmation emails.
- Event reminders.
- Event-change emails.
- Notification history.
- Payment processing.
- Revenue or cash-collection tracking.
- Attendance or check-in metrics.
- Redis.
- Microservices.
- Ticket categories or partial cancellations.

Do not modify existing V1 or Phase 11 business behaviour.

If an important contradiction appears, stop and ask for clarification instead of inventing a decision.

## Completion

Implement Phase 13 incrementally and provide the completion details as part of the normal execution result.

Do not create repeated or redundant reports.

At the end, identify the final Git HEAD, meaningful commits, verification results and any unresolved issues.

Stop after Phase 13. Do not push or deploy.