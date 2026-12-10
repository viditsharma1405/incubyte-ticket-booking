import { execFileSync } from 'node:child_process';

/**
 * Runs once before the integration suite:
 * 1. refuses to run against anything but a database whose name ends in "_test";
 * 2. applies the real migrations, so tests exercise the real schema and constraints.
 */
export default function setup(): void {
  const url = process.env['TEST_DATABASE_URL'];
  if (!url) {
    throw new Error('TEST_DATABASE_URL is not set. Copy backend/.env.example to backend/.env.');
  }
  const databaseName = new URL(url).pathname.replace(/^\//, '');
  if (!databaseName.endsWith('_test')) {
    throw new Error(
      `Refusing to run integration tests against "${databaseName}": the database name must end in "_test".`,
    );
  }
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
