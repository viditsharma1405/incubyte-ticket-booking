/**
 * Creates or updates the administrator from environment variables (ADR-008):
 *   ADMIN_EMAIL, ADMIN_PASSWORD (12+ characters), optional ADMIN_NAME,
 *   plus DATABASE_URL and BCRYPT_ROUNDS from backend/.env.
 * Usage: npm run seed:admin   (production build: npm run seed:admin:prod)
 */
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { ConfigError, parseConfig } from '../config/env.js';
import { createPasswordHasher } from '../modules/auth/index.js';
import { createUsersRepository, ensureAdmin, parseAdminSeedEnv } from '../modules/users/index.js';
import { createPrismaClient } from '../shared/db/prisma.js';

if (existsSync('.env')) {
  process.loadEnvFile('.env'); // never overrides variables that are already set
}

const connectionSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
});

let settings;
let connection;
try {
  connection = parseConfig(connectionSchema, process.env);
  settings = parseAdminSeedEnv(process.env);
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}

const db = createPrismaClient(connection.DATABASE_URL);
try {
  const result = await ensureAdmin(
    { users: createUsersRepository(db), hasher: createPasswordHasher(connection.BCRYPT_ROUNDS) },
    settings,
  );
  console.log(`Admin ${settings.email}: ${result}`);
} finally {
  await db.$disconnect();
}
