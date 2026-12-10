# PHASE 8 — SYSTEM INTEGRATION AND ENGINEERING HARDENING

Act as a strict Staff Engineer conducting a production-readiness review.

Inspect the complete repository.

Do not assume that previously completed features work correctly.

## 1. End-to-end workflows

Test the complete user journey:

Register → Login → Discover events → Search → Select event → Book tickets → View booking → Cancel booking → Verify inventory restoration.

Test the admin journey:

Admin login → Create event → Update event → Add seats → View event → Delete eligible event.

## 2. Integration testing

Verify:
- Frontend/backend contracts.
- Authentication flow.
- Authorization.
- Database persistence.
- Booking transactions.
- Cancellation.
- Search filters.
- Error responses.
- Invalid inputs.

## 3. Security review

Review:
- Password storage.
- JWT handling.
- Role escalation.
- Broken access control.
- Booking ownership.
- Input validation.
- SQL injection protection.
- CORS.
- Rate limiting.
- Security headers.
- Environment secrets.
- Sensitive logging.

Fix actual vulnerabilities.

## 4. Database review

Verify:
- Constraints.
- Indexes.
- Foreign keys.
- Transactions.
- Inventory invariants.
- Historical prices.
- Deletion behavior.
- Concurrent booking correctness.

## 5. Code quality review

Review SOLID principles, coupling, cohesion, duplication, naming, module boundaries and error handling.

Refactor only where justified.

Do not refactor working code merely for stylistic preferences.

## 6. Reliability and observability

Implement or verify:
- Health-check endpoint.
- Database connectivity checks.
- Structured logging.
- Request correlation IDs.
- Graceful shutdown.
- Centralized error handling.

## 7. Optional real-time enhancement

Only if all mandatory functionality is complete and tests pass, evaluate live seat availability using WebSockets.

If implemented:
- Broadcast after database commit.
- Keep PostgreSQL as source of truth.
- Handle reconnects and stale state.
- Explain how multiple instances could use Redis Pub/Sub.

Do not let this optional enhancement compromise core requirements.

## 8. Test reporting

Run the complete test suite.

Generate actual:
- Unit test results.
- Integration test results.
- Frontend test results.
- E2E test results.
- Coverage reports.

Do not fabricate results or coverage percentages.

## Completion criteria

All mandatory workflows pass.

All critical security and consistency problems are resolved.

Any remaining limitations are documented.

Update docs/engineering-context.md.

Stop and present the final engineering review.