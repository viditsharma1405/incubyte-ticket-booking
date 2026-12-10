import { z } from 'zod';

const MAX_PASSWORD_BYTES = 72; // bcrypt ignores everything after 72 bytes

const requiredString = () =>
  z.string({
    error: (issue) => (issue.input === undefined ? 'is required' : 'must be a string'),
  });

const email = requiredString()
  .trim()
  .toLowerCase()
  .pipe(z.email('must be a valid email address').max(254, 'must be at most 254 characters'));

const maxPasswordBytes = (value: string) => Buffer.byteLength(value, 'utf8') <= MAX_PASSWORD_BYTES;

/** Unknown fields, including any `role`, are stripped: registration always creates a user. */
export const registerSchema = z.object({
  name: requiredString()
    .trim()
    .min(1, 'must not be blank')
    .max(100, 'must be at most 100 characters'),
  email,
  password: requiredString()
    .min(8, 'must be at least 8 characters')
    .refine(maxPasswordBytes, 'must be at most 72 bytes'),
});

export type RegisterInput = z.output<typeof registerSchema>;

export const loginSchema = z.object({
  email,
  password: requiredString()
    .min(1, 'is required')
    .refine(maxPasswordBytes, 'must be at most 72 bytes'),
});

export type LoginInput = z.output<typeof loginSchema>;
