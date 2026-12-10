# PHASE 5 — EVENT MANAGEMENT AND DISCOVERY

Implement the Event and Inventory modules.

Use strict TDD. Every meaningful business behavior must have tests before implementation.

## 1. Event management

Implement:
- Create event.
- List upcoming events.
- Retrieve event details if needed by the frontend.
- Update event.
- Delete event.

Admin-only operations must be protected by backend authorization.

## 2. Event validation

Validate:
- Unique event code.
- Event name.
- Venue.
- Category.
- Date and time.
- Ticket price.
- Total seats.
- Available seats.

Use appropriate database constraints in addition to application validation.

Do not allow arbitrary updates to inventory fields through ordinary event updates.

## 3. Event discovery

Implement search by:
- Name.
- Venue.
- Category.
- Date range.
- Price range.

Support pagination and useful sorting.

Use efficient database queries and indexes.

## 4. Inventory management

Implement the admin-only add-seats endpoint.

Adding N seats must increase:
- Total seats by N.
- Available seats by N.

Maintain:

0 <= availableSeats <= totalSeats

Validate that seat additions are positive whole numbers.

## 5. Deletion policy

Review the assignment and document how events with existing bookings are handled.

Do not silently delete booking history or violate foreign-key relationships.

## 6. TDD test coverage

Test:
- Successful creation.
- Duplicate event codes.
- Duplicate code during updates.
- Invalid fields.
- Invalid event date.
- Non-admin access.
- Event updates.
- Event deletion.
- Search combinations.
- Date and price boundaries.
- Empty search results.
- Pagination.
- Adding seats.
- Invalid seat quantities.
- Inventory invariants.

Test important failure scenarios.

## 7. Completion criteria

All event and inventory tests pass.

All mandatory endpoints work.

The database remains consistent.

API documentation is updated.

Update docs/engineering-context.md and commit meaningful changes.

Stop before implementing bookings.