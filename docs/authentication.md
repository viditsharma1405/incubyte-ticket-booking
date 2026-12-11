# Authentication and Authorization

**Phase:** 4. Implements ADR-007 (session cookie), ADR-008 (admin seed) and ADR-014 (CSRF).
Contracts: `api-design.md` §1.2–1.6 and §3. Code: `backend/src/modules/auth`, `backend/src/modules/users`,
`backend/src/shared/http/{origin-check,rate-limit,validation}.ts`.

## Flow

| Step     | Endpoint                                              | Result                                                                   |
| -------- | ----------------------------------------------------- | ------------------------------------------------------------------------ |
| Register | `POST /api/auth/register` `{ name, email, password }` | 201 `{ data: { user } }`, always `role: "user"`; no cookies              |
| Log in   | `POST /api/auth/login` `{ email, password }`          | 200 `{ data: { user, expiresAt } }` + cookies `tb_session` and `tb_csrf` |
| Who am I | `GET /api/auth/me`                                    | 200 `{ data: { user, expiresAt } }`, or 401 (= not logged in)            |
| Log out  | `POST /api/auth/logout`                               | 204, both cookies expired                                                |

## Cookies

| Cookie       | Content                                                                       | Attributes                                                       |
| ------------ | ----------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `tb_session` | HS256 JWT: `sub` (user id), `role`, `jti`, `iat`, `exp` = 1 h                 | `HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=3600`     |
| `tb_csrf`    | `<32 random bytes>.<HMAC-SHA256(CSRF_SECRET, random + "." + jti)>`, base64url | `Secure; SameSite=Strict; Path=/; Max-Age=3600` (readable by JS) |

`Secure` is dropped only when `COOKIE_SECURE=false`, which startup refuses in production.

## Middleware order on protected routes

```
origin check (all unsafe methods) → authenticate → requireCsrf (unsafe methods) → requireRole('admin') → validation → service
```

| Layer                  | Fails with            | Notes                                                                                                                                                                        |
| ---------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rate limit             | 429 `RATE_LIMITED`    | API: 300 / 15 min / IP. Register + login together: 10 / min / IP                                                                                                             |
| Origin check           | 403 `CSRF_REJECTED`   | Present `Origin` must equal `APP_ORIGIN` exactly; no `Origin` (curl) passes                                                                                                  |
| `authenticate`         | 401 `UNAUTHENTICATED` | Verifies the JWT (HS256 pinned, expiry from the app clock), then **loads the user from the database**: deleted users are rejected and role changes apply on the next request |
| `requireCsrf`          | 403 `CSRF_REJECTED`   | `X-CSRF-Token` must equal the `tb_csrf` cookie (constant-time) and be signed for this session's `jti`                                                                        |
| `requireRole('admin')` | 403 `FORBIDDEN`       | Uses the database role, never the token claim                                                                                                                                |

Register, login and logout have no session, so they rely on the Origin check (which also blocks
login CSRF). `GET` requests never change state and need no CSRF token.

## Passwords and accounts

- bcrypt (`bcryptjs`), cost `BCRYPT_ROUNDS` (default 12; tests use 4). Passwords: 8 characters to
  72 bytes (bcrypt's limit). Hashes never leave the users repository's callers; `toUserDto` omits them.
- Unknown email and wrong password give the identical 401 `INVALID_CREDENTIALS`, and an unknown
  email still costs one bcrypt comparison (against a dummy hash), so timing doesn't reveal accounts.
- Emails are trimmed and lowercased; the unique index decides duplicates (409 `EMAIL_TAKEN`), also
  for simultaneous registrations.
- Admins come only from `npm run seed:admin` (`ADMIN_EMAIL`, `ADMIN_PASSWORD` ≥ 12 chars, optional
  `ADMIN_NAME`). See ADR-008 for its exact, idempotent behaviour.

## Configuration (`backend/.env`, validated at startup)

`JWT_SECRET`, `CSRF_SECRET` (≥ 32 chars, different), `APP_ORIGIN` (e.g. `http://localhost:5173`),
`COOKIE_SECURE` (default `true`), `BCRYPT_ROUNDS` (4–15, default 12), `AUTH_RATE_LIMIT_MAX`
(default 10), `API_RATE_LIMIT_MAX` (default 300).

## Trying it with curl

```bash
B=http://localhost:3000/api
curl -s -H 'Content-Type: application/json' \
  -d '{"name":"Asha","email":"asha@example.com","password":"correct horse battery"}' $B/auth/register
curl -s -c jar -H 'Content-Type: application/json' \
  -d '{"email":"asha@example.com","password":"correct horse battery"}' $B/auth/login
curl -s -b jar $B/auth/me
# Authenticated POST/PUT/DELETE (from Phase 5) add the CSRF header:
#   -b jar -H "X-CSRF-Token: $(awk '$6=="tb_csrf"{print $7}' jar)"
curl -s -b jar -X POST $B/auth/logout
```

## Known limits (accepted in ADR-007)

- Logout clears the cookies but does not revoke the JWT server-side; a copied token stays valid until
  it expires (≤ 1 h). HttpOnly makes copying it from the page impossible for scripts.
- Rate-limit counters are in memory: they reset on restart and are per process (accepted for one
  deployable).
- Behind a reverse proxy, set `TRUST_PROXY` (hop count or proxy addresses) so `req.ip` is the
  client's address; nothing is trusted by default and catch-alls are refused (ADR-017, Phase 8).
- The frontend API client sends the `tb_csrf` value as `X-CSRF-Token` on POST/PUT/DELETE
  (Phase 7; unit and real-browser tests).

## Tests

| File                                            | Covers                                                                              |
| ----------------------------------------------- | ----------------------------------------------------------------------------------- |
| `src/config/env.test.ts`                        | Secrets, origin, cookie and limit settings refused when missing or invalid          |
| `src/modules/auth/password-hasher.test.ts`      | Hashing, salting, cost, unknown-user path                                           |
| `src/modules/auth/session-token.test.ts`        | Expiry boundary, wrong secret, tampering, `alg: none`, other algorithms, bad claims |
| `src/modules/auth/csrf-token.test.ts`           | Header/cookie match, other session, forged and malformed tokens                     |
| `tests/integration/auth-register.test.ts`       | EC-AUTH-01…09                                                                       |
| `tests/integration/auth-login.test.ts`          | EC-AUTH-10…12, cookie attributes                                                    |
| `tests/integration/auth-session.test.ts`        | `/me`, logout, EC-MW-01…05, 07, 08                                                  |
| `tests/integration/auth-authorization.test.ts`  | `requireCsrf`, `requireRole`, check order (EC-MW-06, 08, 09)                        |
| `tests/integration/security-origin.test.ts`     | Origin check (EC-MW-10)                                                             |
| `tests/integration/security-rate-limit.test.ts` | EC-AUTH-13 and the API limit                                                        |
| `tests/integration/admin-seed.test.ts`          | Seed behaviour, env validation, CLI                                                 |
| `tests/integration/app.test.ts`                 | EC-AUTH-14 (database down)                                                          |
