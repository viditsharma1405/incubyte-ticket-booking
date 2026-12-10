import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/generated/**', 'src/**/*.test.ts', 'src/server.ts', 'src/scripts/**'],
      reporter: ['text', 'html', 'json-summary'],
    },
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
          // Integration files share one database, so they run one at a time.
          fileParallelism: false,
          globalSetup: ['tests/helpers/global-setup.ts'],
          env: {
            NODE_ENV: 'test',
            // The app under test always talks to the _test database.
            DATABASE_URL: process.env['TEST_DATABASE_URL'] ?? '',
          },
        },
      },
    ],
  },
});
