# PHASE 7 — COMPLETE REACT FRONTEND

Build the complete frontend for the Event Ticket Booking System.

Act as a senior frontend engineer and product-minded UI developer.

The backend APIs are already implemented. Inspect their actual contracts before integrating.

Do not invent endpoints or assume response formats.

## Technology

- React.
- TypeScript.
- Vite.
- HTML5.
- CSS3.
- Tailwind CSS.
- React Router.

## 1. Design direction

Build a polished, modern event discovery and ticket booking experience.

The interface should feel like a professional ticketing product.

Prioritize:
- Visual hierarchy.
- Clear typography.
- Consistent spacing.
- Responsive layouts.
- Reusable components.
- Accessibility.
- Intuitive navigation.
- Good loading and error states.

Avoid generic-looking CRUD dashboards.

Use a consistent design system.

## 2. Required pages

Authentication:
- Registration.
- Login.

User:
- Event discovery homepage.
- Event details.
- Search and filters.
- Booking interface.
- My Bookings.
- Booking cancellation confirmation.

Admin:
- Admin dashboard.
- Create event.
- Edit event.
- Delete event.
- Add seats.

## 3. API integration

Create a centralized API client.

Implement:
- Authentication handling.
- Request and response types.
- Error handling.
- Loading states.
- Appropriate token handling.
- Session expiry behavior.

Do not duplicate API communication logic across components.

## 4. UX requirements

- Disable booking for sold-out events.
- Disable booking for events that have already started.
- Validate ticket quantity.
- Display booking confirmation.
- Show historical booking price.
- Show cancelled booking status.
- Only show admin functionality to administrators.
- Still enforce all permissions on the backend.
- Provide empty states and useful error messages.

## 5. Frontend TDD

Write meaningful component and integration tests.

Test:
- Registration form.
- Login form.
- Event listing.
- Search and filtering.
- Booking quantity validation.
- Sold-out behavior.
- Booking success.
- My Bookings.
- Cancellation.
- Admin route protection.
- Admin event forms.
- Loading and error states.

Use React Testing Library.

Use Playwright for the critical complete user workflows where practical.

## 6. Quality

Avoid:
- Giant components.
- Duplicated API logic.
- Excessive global state.
- Unnecessary dependencies.
- Business rules existing only in the frontend.

Use appropriate hooks and reusable components.

## 7. Completion criteria

All required pages work.

All required backend workflows are integrated.

Frontend tests pass.

Responsive behavior is verified.

Update screenshots and documentation.

Update docs/engineering-context.md.

Stop before final integration hardening.