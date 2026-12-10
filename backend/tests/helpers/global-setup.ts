import { execFileSync } from 'node:child_process';
import { assertTestDatabaseUrl } from './test-database-guard.js';

/**
 * Runs once before the integration suite:
 * 1. refuses to run against anything but a database whose name ends in "_test";
 * 2. applies the real migrations, so tests exercise the real schema and constraints.
 */
export default function setup(): void {
  const url = assertTestDatabaseUrl(process.env['TEST_DATABASE_URL']);
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
