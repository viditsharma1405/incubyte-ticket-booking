import { AppError } from '../../shared/errors/app-error.js';
import { isUniqueViolation } from '../../shared/db/errors.js';
import type { UserRecord, UsersRepository } from '../users/index.js';
import type { RegisterInput } from './auth.schemas.js';
import type { PasswordHasher } from './password-hasher.js';

export interface AuthService {
  register(input: RegisterInput): Promise<UserRecord>;
}

export function createAuthService({
  users,
  hasher,
}: {
  users: UsersRepository;
  hasher: PasswordHasher;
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
  };
}
