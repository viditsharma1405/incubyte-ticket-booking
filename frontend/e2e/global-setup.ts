import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

/**
 * Empties the _test database and creates an administrator with a password generated for this
 * run only (ADR-008 seed script; nothing is hardcoded). Tests read the credentials from
 * process.env, which Playwright passes on to its workers.
 */
export default function globalSetup() {
  const cwd = process.env['E2E_BACKEND_DIR']!;
  const env = { ...process.env, DATABASE_URL: process.env['E2E_DATABASE_URL']! };
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { cwd, env, stdio: 'ignore' });
  execFileSync('npx', ['prisma', 'db', 'execute', '--stdin'], {
    cwd,
    env,
    // The curated venues (ADR-019) stay; venues added by earlier runs go.
    input:
      'TRUNCATE TABLE notification_attempts, notification_outbox, waitlist_wakeups, ' +
      'waitlist_entries, bookings, events, users RESTART IDENTITY CASCADE; ' +
      'DELETE FROM venues WHERE NOT is_predefined; UPDATE venues SET is_active = true;',
    stdio: ['pipe', 'ignore', 'inherit'],
  });

  process.env['E2E_ADMIN_EMAIL'] = 'e2e-admin@example.com';
  process.env['E2E_ADMIN_PASSWORD'] = randomBytes(24).toString('base64url');
  execFileSync('npm', ['run', '--silent', 'seed:admin'], {
    cwd,
    env: {
      ...env,
      ADMIN_EMAIL: process.env['E2E_ADMIN_EMAIL'],
      ADMIN_PASSWORD: process.env['E2E_ADMIN_PASSWORD'],
      ADMIN_NAME: 'Event Admin',
      BCRYPT_ROUNDS: '4',
    },
    stdio: 'ignore',
  });
}
