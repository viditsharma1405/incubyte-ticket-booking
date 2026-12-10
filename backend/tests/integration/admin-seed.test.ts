import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ConfigError } from '../../src/config/env.js';
import { createPasswordHasher } from '../../src/modules/auth/index.js';
import {
  createUsersRepository,
  ensureAdmin,
  parseAdminSeedEnv,
} from '../../src/modules/users/index.js';
import { createUser } from '../helpers/auth.js';
import { createTestPrisma, resetDatabase } from '../helpers/database.js';

const prisma = createTestPrisma();
const hasher = createPasswordHasher(4);
const deps = { users: createUsersRepository(prisma), hasher };
const admin = { email: 'admin@example.com', password: 'a-long-admin-password', name: 'Site Admin' };

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

const stored = () => prisma.user.findUniqueOrThrow({ where: { email: admin.email } });

describe('ensureAdmin (ADR-008)', () => {
  it('creates the admin when the email is not registered', async () => {
    await expect(ensureAdmin(deps, admin)).resolves.toBe('created');

    const user = await stored();
    expect(user).toMatchObject({ email: admin.email, name: 'Site Admin', role: 'admin' });
    await expect(hasher.verify(admin.password, user.passwordHash)).resolves.toBe(true);
  });

  it('changes nothing when run again with the same settings (idempotent)', async () => {
    await ensureAdmin(deps, admin);
    const before = await stored();

    await expect(ensureAdmin(deps, admin)).resolves.toBe('unchanged');

    expect(await stored()).toEqual(before);
    await expect(prisma.user.count()).resolves.toBe(1);
  });

  it('sets the configured password when the admin exists with another password', async () => {
    await ensureAdmin(deps, admin);

    await expect(ensureAdmin(deps, { ...admin, password: 'a-new-admin-password' })).resolves.toBe(
      'password-updated',
    );

    const user = await stored();
    await expect(hasher.verify('a-new-admin-password', user.passwordHash)).resolves.toBe(true);
    await expect(hasher.verify(admin.password, user.passwordHash)).resolves.toBe(false);
  });

  it('promotes a registered normal user and replaces their password', async () => {
    const existing = await createUser(prisma, { email: admin.email, name: 'Registered First' });

    await expect(ensureAdmin(deps, admin)).resolves.toBe('promoted');

    const user = await stored();
    expect(user).toMatchObject({ id: existing.id, role: 'admin', name: 'Registered First' });
    // Whoever registered this email first can no longer log in with their own password.
    await expect(hasher.verify(admin.password, user.passwordHash)).resolves.toBe(true);
    await expect(hasher.verify('correct horse battery', user.passwordHash)).resolves.toBe(false);
  });

  it('leaves other users untouched', async () => {
    const other = await createUser(prisma, { email: 'someone@example.com' });

    await ensureAdmin(deps, admin);

    expect(await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).toEqual(other);
  });
});

describe('parseAdminSeedEnv', () => {
  const env = { ADMIN_EMAIL: ' Admin@Example.com ', ADMIN_PASSWORD: 'a-long-admin-password' };

  it('normalises the email and defaults the name', () => {
    expect(parseAdminSeedEnv(env)).toEqual({
      email: 'admin@example.com',
      password: 'a-long-admin-password',
      name: 'Administrator',
    });
  });

  it('uses ADMIN_NAME when given', () => {
    expect(parseAdminSeedEnv({ ...env, ADMIN_NAME: 'Site Admin' }).name).toBe('Site Admin');
  });

  it.each([
    ['ADMIN_EMAIL is missing', { ADMIN_PASSWORD: env.ADMIN_PASSWORD }, 'ADMIN_EMAIL'],
    ['ADMIN_EMAIL is invalid', { ...env, ADMIN_EMAIL: 'admin' }, 'ADMIN_EMAIL'],
    ['ADMIN_PASSWORD is missing', { ADMIN_EMAIL: env.ADMIN_EMAIL }, 'ADMIN_PASSWORD'],
    [
      'ADMIN_PASSWORD is shorter than 12',
      { ...env, ADMIN_PASSWORD: 'elevenchars' },
      'ADMIN_PASSWORD',
    ],
    [
      'ADMIN_PASSWORD is over 72 bytes',
      { ...env, ADMIN_PASSWORD: 'a'.repeat(73) },
      'ADMIN_PASSWORD',
    ],
  ])('refuses to run when %s', (_case, source, variable) => {
    expect(() => parseAdminSeedEnv(source)).toThrow(ConfigError);
    expect(() => parseAdminSeedEnv(source)).toThrow(variable);
  });

  it('never echoes the password', () => {
    expect(() => parseAdminSeedEnv({ ...env, ADMIN_PASSWORD: 'tooshort' })).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining('tooshort') as unknown,
      }) as Error,
    );
  });
});

describe('npm run seed:admin', () => {
  const run = (extraEnv: Record<string, string>) =>
    promisify(execFile)('npx', ['tsx', 'src/scripts/seed-admin.ts'], {
      env: { ...process.env, BCRYPT_ROUNDS: '4', ...extraEnv },
    }).then(
      ({ stdout, stderr }) => ({ code: 0, output: stdout + stderr }),
      (error: { code: number; stdout: string; stderr: string }) => ({
        code: error.code,
        output: error.stdout + error.stderr,
      }),
    );

  it('creates the admin from environment variables without printing the password', async () => {
    const result = await run({ ADMIN_EMAIL: admin.email, ADMIN_PASSWORD: admin.password });

    expect(result.code, result.output).toBe(0);
    expect(result.output).toContain('admin@example.com: created');
    expect(result.output).not.toContain(admin.password);
    expect((await stored()).role).toBe('admin');
  });

  it('exits with 1 and names the missing variable', async () => {
    const result = await run({ ADMIN_EMAIL: admin.email, ADMIN_PASSWORD: '' });

    expect(result.code).toBe(1);
    expect(result.output).toContain('ADMIN_PASSWORD');
    await expect(prisma.user.count()).resolves.toBe(0);
  });
});
