import type { Express } from 'express';
import { createApp } from '../../src/app.js';
import { parseEnv, type Env } from '../../src/config/env.js';
import type { Clock } from '../../src/shared/clock/clock.js';
import type { SeatFeed } from '../../src/modules/live/index.js';
import type { Database } from '../../src/shared/db/prisma.js';
import { silentLogger } from './database.js';

export const TEST_ORIGIN = 'http://localhost:5173';

/**
 * Real, validated configuration for tests: fixed test-only secrets, the minimum bcrypt cost
 * (fast tests) and rate limits high enough not to interfere (rate-limit tests lower them).
 */
export function testConfig(overrides: Record<string, string> = {}): Env {
  return parseEnv({
    NODE_ENV: 'test',
    DATABASE_URL: process.env['DATABASE_URL'],
    JWT_SECRET: 'test-jwt-secret-that-is-at-least-32-chars',
    CSRF_SECRET: 'test-csrf-secret-that-is-at-least-32-chars',
    APP_ORIGIN: TEST_ORIGIN,
    BCRYPT_ROUNDS: '4',
    AUTH_RATE_LIMIT_MAX: '1000',
    API_RATE_LIMIT_MAX: '10000',
    ...overrides,
  });
}

/** A clock the test controls. */
export function createSettableClock(start = new Date()) {
  let now = start;
  return {
    now: () => now,
    set(value: Date) {
      now = value;
    },
    advanceSeconds(seconds: number) {
      now = new Date(now.getTime() + seconds * 1000);
    },
  } satisfies Clock & Record<string, unknown>;
}

export function createTestApp(
  db: Database,
  options: { clock?: Clock; config?: Record<string, string>; seatFeed?: SeatFeed } = {},
): Express {
  return createApp({
    db,
    config: testConfig(options.config),
    clock: options.clock,
    logger: silentLogger,
    seatFeed: options.seatFeed,
  });
}
