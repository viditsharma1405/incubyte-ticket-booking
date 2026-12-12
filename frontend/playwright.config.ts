import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the real stack: the compiled API on port 3100 using the
 * integration-test database (its name must end in _test; it is emptied before each run), and
 * the production frontend build served by `vite preview` on 4173 with /api proxied to the API,
 * exactly as the browser sees it in production (one origin, ADR-014).
 * Run separately from the backend integration tests: both use the _test database.
 */
const backendDir = fileURLToPath(new URL('../backend/', import.meta.url));
const envFile = `${backendDir}.env`;
const fileEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
const databaseUrl = process.env['E2E_DATABASE_URL'] ?? fileEnv['TEST_DATABASE_URL'] ?? '';
if (!new URL(databaseUrl || 'postgresql://x/missing').pathname.endsWith('_test')) {
  throw new Error(
    'E2E tests need TEST_DATABASE_URL (backend/.env) naming a database ending in _test.',
  );
}
process.env['E2E_DATABASE_URL'] = databaseUrl;
process.env['E2E_BACKEND_DIR'] = backendDir;

export const APP_URL = 'http://localhost:4173';
const API_PORT = '3100';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env['CI'],
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: APP_URL,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  projects: [
    // Screenshots first, so they show a fresh catalogue rather than leftovers of other tests.
    { name: 'screenshots', testMatch: /screenshots\.spec\.ts/ },
    { name: 'journeys', testIgnore: /screenshots\.spec\.ts/, dependencies: ['screenshots'] },
  ],
  webServer: [
    {
      command: 'npm run build && node dist/server.js',
      cwd: backendDir,
      url: `http://localhost:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        NODE_ENV: 'development',
        PORT: API_PORT,
        DATABASE_URL: databaseUrl,
        APP_ORIGIN: APP_URL,
        COOKIE_SECURE: 'false',
        BCRYPT_ROUNDS: '4',
        AUTH_RATE_LIMIT_MAX: '1000',
        API_RATE_LIMIT_MAX: '100000',
        // The waitlist worker (ADR-023): fast ticks for the journeys; no email leaves the machine.
        EMAIL_PROVIDER: 'log',
        WORKER_POLL_INTERVAL_MS: '200',
      },
    },
    {
      command: 'npm run build && npx vite preview',
      url: APP_URL,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { API_PROXY_TARGET: `http://localhost:${API_PORT}` },
    },
  ],
});
