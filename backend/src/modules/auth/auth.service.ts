import { isUniqueViolation } from '../../shared/db/errors.js';
import { AppError } from '../../shared/errors/app-error.js';
import type { UserRecord, UsersRepository } from '../users/index.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';
import type { CsrfTokens } from './csrf-token.js';
import type { PasswordHasher } from './password-hasher.js';
import type { SessionTokens } from './session-token.js';

/** What a successful login produces; the controller turns tokens into cookies. */
export interface LoginResult {
  user: UserRecord;
  sessionToken: string;
  csrfToken: string;
  expiresAt: Date;
}

export interface AuthService {
  register(input: RegisterInput): Promise<UserRecord>;
  login(input: LoginInput): Promise<LoginResult>;
}

export function createAuthService({
  users,
  hasher,
  sessions,
  csrf,
}: {
  users: UsersRepository;
  hasher: PasswordHasher;
  sessions: SessionTokens;
  csrf: CsrfTokens;
}): AuthService {
  return {
    async register({ name, email, password }) {
      const passwordHash = await hasher.hash(password);
      try {
        // Public registration can only ever create a normal user (BR-16).
        return await users.create({ name, email, passwordHash, role: 'user' });
      } catch (error) {
        // The unique index is the only race-free duplicate check (database-design section 8).
        if (isUniqueViolation(error)) {
          throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
        }
        throw error;
      }
    },

    async login({ email, password }) {
      const user = await users.findByEmail(email);
      // Always runs bcrypt, and gives one answer for unknown email and wrong password,
      // so neither the response nor its timing reveals which emails are registered.
      const valid = await hasher.verify(password, user?.passwordHash ?? null);
      if (!user || !valid) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      }
      const session = sessions.issue({ userId: user.id, role: user.role });
      return {
        user,
        sessionToken: session.token,
        csrfToken: csrf.issue(session.jti),
        expiresAt: session.expiresAt,
      };
    },
  };
}
