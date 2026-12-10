# PHASE 4 — AUTHENTICATION AND AUTHORIZATION

Implement authentication and authorization using strict Red-Green-Refactor TDD.

Read CLAUDE.md, engineering-context.md and the approved architecture before starting.

## Features

1. User registration.
2. User login.
3. Secure password hashing.
4. JWT generation and verification.
5. Authentication middleware.
6. Role-based access control.
7. Admin seeding mechanism.

Roles:
- USER
- ADMIN

Public registration must always create USER accounts.

## TDD requirements

Write tests before implementation.

Registration tests:
- Valid registration.
- Duplicate email.
- Invalid email.
- Missing fields.
- Weak password, if required by the documented validation policy.
- Password stored as a hash.
- Attempt to self-register as ADMIN.

Login tests:
- Valid credentials.
- Incorrect password.
- Unknown email.
- Missing credentials.
- Malformed request.

Authorization tests:
- Missing token.
- Invalid token.
- Expired token.
- Valid USER token.
- Valid ADMIN token.
- USER accessing admin endpoint.
- ADMIN accessing admin endpoint.

## Security

- Never store plain-text passwords.
- Never trust role information submitted by clients.
- Validate JWT signatures and expiration.
- Keep secrets in environment variables.
- Use consistent authentication errors.
- Consider current database role when authorizing privileged operations.
- Protect sensitive data in responses.

## Code quality

Keep authentication logic separate from controllers and persistence.

Avoid unnecessary abstractions.

## Completion criteria

All authentication tests pass.

All relevant integration tests pass.

Type checking and linting pass.

Update:
- Authentication documentation.
- API documentation.
- Engineering context.
- Git history.

Provide an actual test report.

Stop after completing authentication and authorization. Do not implement events yet.