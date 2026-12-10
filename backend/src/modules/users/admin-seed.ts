import { z } from 'zod';
import { parseConfig } from '../../config/env.js';
import type { UsersRepository } from './users.repository.js';

/** The two hashing operations the seed needs (implemented by the auth module's hasher). */
export interface AdminPasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string | null): Promise<boolean>;
}

export interface AdminSettings {
  email: string;
  password: string;
  name: string;
}

export type AdminSeedResult = 'created' | 'promoted' | 'password-updated' | 'unchanged';

const adminSeedEnvSchema = z
  .object({
    ADMIN_EMAIL: z.string().trim().toLowerCase().pipe(z.email().max(254)),
    ADMIN_PASSWORD: z
      .string()
      .min(12)
      .refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
    ADMIN_NAME: z.string().trim().min(1).max(100).default('Administrator'),
  })
  .transform(({ ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME }) => ({
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    name: ADMIN_NAME,
  }));

export function parseAdminSeedEnv(source: Record<string, string | undefined>): AdminSettings {
  return parseConfig(adminSeedEnvSchema, source);
}

/**
 * Makes sure the configured account exists as an admin with the configured password
 * (ADR-008). Safe to run any number of times. This is the only way an admin is created:
 * public registration always creates normal users (BR-16).
 */
export async function ensureAdmin(
  { users, hasher }: { users: UsersRepository; hasher: AdminPasswordHasher },
  { email, password, name }: AdminSettings,
): Promise<AdminSeedResult> {
  const existing = await users.findByEmail(email);
  if (!existing) {
    await users.create({ email, name, role: 'admin', passwordHash: await hasher.hash(password) });
    return 'created';
  }
  if (existing.role !== 'admin') {
    // Replacing the password matters: someone may have registered this email first.
    await users.update(existing.id, { role: 'admin', passwordHash: await hasher.hash(password) });
    return 'promoted';
  }
  if (await hasher.verify(password, existing.passwordHash)) return 'unchanged';
  await users.update(existing.id, { passwordHash: await hasher.hash(password) });
  return 'password-updated';
}
