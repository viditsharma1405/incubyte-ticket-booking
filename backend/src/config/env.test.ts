import { describe, expect, it } from 'vitest';
import { ConfigError, configWarnings, parseEnv } from './env.js';

const validEnv = {
  DATABASE_URL: 'postgresql://user:secret@localhost:5433/ticket_booking?schema=public',
  JWT_SECRET: 'j'.repeat(32),
  CSRF_SECRET: 'c'.repeat(32),
  APP_ORIGIN: 'http://localhost:5173',
};

describe('parseEnv', () => {
  it('accepts an https origin with a port and explicit settings', () => {
    const env = parseEnv({
      ...validEnv,
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://tickets.example.com:8443',
      COOKIE_SECURE: 'true',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_test_key_not_real',
      EMAIL_FROM_ADDRESS: 'tickets@example.com',
      BCRYPT_ROUNDS: '10',
      AUTH_RATE_LIMIT_MAX: '5',
      API_RATE_LIMIT_MAX: '1000',
    });

    expect(env).toMatchObject({
      APP_ORIGIN: 'https://tickets.example.com:8443',
      COOKIE_SECURE: true,
      BCRYPT_ROUNDS: 10,
      AUTH_RATE_LIMIT_MAX: 5,
      API_RATE_LIMIT_MAX: 1000,
    });
  });

  it('allows COOKIE_SECURE=false outside production (local http development)', () => {
    expect(parseEnv({ ...validEnv, COOKIE_SECURE: 'false' }).COOKIE_SECURE).toBe(false);
  });

  it('applies defaults for optional settings', () => {
    const env = parseEnv(validEnv);

    expect(env).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: validEnv.DATABASE_URL,
      JWT_SECRET: validEnv.JWT_SECRET,
      CSRF_SECRET: validEnv.CSRF_SECRET,
      APP_ORIGIN: 'http://localhost:5173',
      COOKIE_SECURE: true,
      BCRYPT_ROUNDS: 12,
      AUTH_RATE_LIMIT_MAX: 10,
      API_RATE_LIMIT_MAX: 300,
      MAX_SEATS_PER_EVENT: 1_000_000,
      MAX_TICKETS_PER_BOOKING: 100_000,
      DB_POOL_MAX: 10,
      DB_POOL_TIMEOUT_MS: 5_000,
      DB_LOCK_TIMEOUT_MS: 2_000,
      DB_STATEMENT_TIMEOUT_MS: 10_000,
      TRUST_PROXY: false,
      LIVE_MAX_STREAMS: 1_000,
      LIVE_MAX_STREAMS_PER_USER: 5,
      LIVE_STREAM_MAX_SECONDS: 900,
      WAITLIST_MAX_ACTIVE_PER_USER: 50,
      WAITLIST_NOTIFICATION_MINUTES: 30,
      WORKER_BATCH_SIZE: 20,
      WORKER_ENABLED: true,
      WORKER_POLL_INTERVAL_MS: 5000,
      WORKER_STOP_TIMEOUT_MS: 5000,
      WORKER_LEASE_SECONDS: 120,
      EMAIL_SEND_TIMEOUT_MS: 10_000,
      RESEND_MAX_PER_SECOND: 2,
      NOTIFICATION_MAX_ATTEMPTS: 5,
      NOTIFICATION_RETRY_BASE_SECONDS: 60,
      NOTIFICATION_RETRY_MAX_SECONDS: 3600,
      ANALYTICS_MAX_RANGE_DAYS: 366,
      EMAIL_PROVIDER: 'log',
      EMAIL_FROM_NAME: 'Event Tickets',
      ALLOW_LOG_EMAIL_IN_PRODUCTION: false,
      DEMO_ADMIN_LOGIN: false,
    });
  });

  describe('TRUST_PROXY (ISS-06): only explicitly named proxies are trusted', () => {
    it.each([
      ['empty (trust nobody)', '', false],
      ['a hop count', '1', 1],
      ['the largest hop count', '10', 10],
      ['one address', '10.0.0.5', ['10.0.0.5']],
      [
        'a list of addresses and subnets',
        ' 10.0.0.5, 192.168.0.0/16 ,::1, fd00::/8',
        ['10.0.0.5', '192.168.0.0/16', '::1', 'fd00::/8'],
      ],
      ["Express's named ranges", 'loopback,uniquelocal', ['loopback', 'uniquelocal']],
    ])('accepts %s', (_case, value, expected) => {
      expect(parseEnv({ ...validEnv, TRUST_PROXY: value }).TRUST_PROXY).toEqual(expected);
    });

    it.each([
      ['true', 'true'],
      ['a wildcard', '*'],
      ['every IPv4 address', '0.0.0.0/0'],
      ['every IPv6 address', '::/0'],
      ['a list hiding a catch-all', '10.0.0.5,0.0.0.0/0'],
      ['zero hops', '0'],
      ['more than 10 hops', '11'],
      ['an invalid address', '10.0.0.300'],
      ['an invalid prefix', '10.0.0.0/33'],
      ['an unknown word', 'proxies'],
    ])('refuses %s', (_case, value) => {
      expect(() => parseEnv({ ...validEnv, TRUST_PROXY: value })).toThrow('TRUST_PROXY');
    });
  });

  it('accepts explicit database pool and timeout settings (ISS-05)', () => {
    const env = parseEnv({
      ...validEnv,
      DB_POOL_MAX: '25',
      DB_POOL_TIMEOUT_MS: '3000',
      DB_LOCK_TIMEOUT_MS: '500',
      DB_STATEMENT_TIMEOUT_MS: '8000',
    });

    expect(env).toMatchObject({
      DB_POOL_MAX: 25,
      DB_POOL_TIMEOUT_MS: 3_000,
      DB_LOCK_TIMEOUT_MS: 500,
      DB_STATEMENT_TIMEOUT_MS: 8_000,
    });
  });

  it('requires the lock timeout to be below the statement timeout (ISS-05)', () => {
    const source = { ...validEnv, DB_LOCK_TIMEOUT_MS: '10000', DB_STATEMENT_TIMEOUT_MS: '10000' };

    expect(() => parseEnv(source)).toThrow(ConfigError);
    expect(() => parseEnv(source)).toThrow('DB_LOCK_TIMEOUT_MS');
  });

  it('accepts MAX_TICKETS_PER_BOOKING up to the database ceiling of 1 000 000 (ADR-015)', () => {
    expect(
      parseEnv({ ...validEnv, MAX_TICKETS_PER_BOOKING: '1000000' }).MAX_TICKETS_PER_BOOKING,
    ).toBe(1_000_000);
  });

  it('accepts MAX_SEATS_PER_EVENT up to the database ceiling of 1 000 000 000 (ADR-015)', () => {
    expect(parseEnv({ ...validEnv, MAX_SEATS_PER_EVENT: '1000000000' }).MAX_SEATS_PER_EVENT).toBe(
      1_000_000_000,
    );
  });

  it('can switch the worker off (WORKER_ENABLED=false)', () => {
    expect(parseEnv({ ...validEnv, WORKER_ENABLED: 'false' }).WORKER_ENABLED).toBe(false);
  });

  it('coerces PORT from a string', () => {
    expect(parseEnv({ ...validEnv, PORT: '8080' }).PORT).toBe(8080);
  });

  it('accepts the postgres:// scheme', () => {
    const url = 'postgres://user:secret@localhost:5433/db';
    expect(parseEnv({ ...validEnv, DATABASE_URL: url }).DATABASE_URL).toBe(url);
  });

  it('ignores unrelated variables', () => {
    expect(parseEnv({ ...validEnv, HOME: '/home/someone' })).not.toHaveProperty('HOME');
  });

  it.each([
    ['DATABASE_URL is missing', { ...validEnv, DATABASE_URL: undefined }, 'DATABASE_URL'],
    [
      'DATABASE_URL is not PostgreSQL',
      { ...validEnv, DATABASE_URL: 'mysql://u:p@localhost/db' },
      'DATABASE_URL',
    ],
    ['DATABASE_URL is not a URL', { ...validEnv, DATABASE_URL: 'not a url' }, 'DATABASE_URL'],
    ['JWT_SECRET is missing', { ...validEnv, JWT_SECRET: undefined }, 'JWT_SECRET'],
    [
      'JWT_SECRET is shorter than 32 characters',
      { ...validEnv, JWT_SECRET: 'j'.repeat(31) },
      'JWT_SECRET',
    ],
    ['CSRF_SECRET is missing', { ...validEnv, CSRF_SECRET: undefined }, 'CSRF_SECRET'],
    [
      'CSRF_SECRET is shorter than 32 characters',
      { ...validEnv, CSRF_SECRET: 'c'.repeat(31) },
      'CSRF_SECRET',
    ],
    [
      'CSRF_SECRET equals JWT_SECRET',
      { ...validEnv, CSRF_SECRET: validEnv.JWT_SECRET },
      'CSRF_SECRET',
    ],
    ['APP_ORIGIN is missing', { ...validEnv, APP_ORIGIN: undefined }, 'APP_ORIGIN'],
    [
      'APP_ORIGIN has a path',
      { ...validEnv, APP_ORIGIN: 'http://localhost:5173/app' },
      'APP_ORIGIN',
    ],
    [
      'APP_ORIGIN has a trailing slash',
      { ...validEnv, APP_ORIGIN: 'http://localhost:5173/' },
      'APP_ORIGIN',
    ],
    ['APP_ORIGIN is not http(s)', { ...validEnv, APP_ORIGIN: 'ftp://localhost' }, 'APP_ORIGIN'],
    ['APP_ORIGIN has no scheme', { ...validEnv, APP_ORIGIN: 'localhost:5173' }, 'APP_ORIGIN'],
    ['APP_ORIGIN is not a URL', { ...validEnv, APP_ORIGIN: 'not a url' }, 'APP_ORIGIN'],
    ['COOKIE_SECURE is not true/false', { ...validEnv, COOKIE_SECURE: 'yes' }, 'COOKIE_SECURE'],
    [
      'COOKIE_SECURE is false in production',
      { ...validEnv, NODE_ENV: 'production', COOKIE_SECURE: 'false' },
      'COOKIE_SECURE',
    ],
    ['BCRYPT_ROUNDS is below 4', { ...validEnv, BCRYPT_ROUNDS: '3' }, 'BCRYPT_ROUNDS'],
    ['BCRYPT_ROUNDS is above 15', { ...validEnv, BCRYPT_ROUNDS: '16' }, 'BCRYPT_ROUNDS'],
    [
      'AUTH_RATE_LIMIT_MAX is zero',
      { ...validEnv, AUTH_RATE_LIMIT_MAX: '0' },
      'AUTH_RATE_LIMIT_MAX',
    ],
    [
      'API_RATE_LIMIT_MAX is not a number',
      { ...validEnv, API_RATE_LIMIT_MAX: 'many' },
      'API_RATE_LIMIT_MAX',
    ],
    [
      'MAX_SEATS_PER_EVENT is zero',
      { ...validEnv, MAX_SEATS_PER_EVENT: '0' },
      'MAX_SEATS_PER_EVENT',
    ],
    [
      'MAX_SEATS_PER_EVENT is above the database ceiling',
      { ...validEnv, MAX_SEATS_PER_EVENT: '1000000001' },
      'MAX_SEATS_PER_EVENT',
    ],
    [
      'MAX_SEATS_PER_EVENT is not a whole number',
      { ...validEnv, MAX_SEATS_PER_EVENT: '10.5' },
      'MAX_SEATS_PER_EVENT',
    ],
    [
      'MAX_TICKETS_PER_BOOKING is zero',
      { ...validEnv, MAX_TICKETS_PER_BOOKING: '0' },
      'MAX_TICKETS_PER_BOOKING',
    ],
    [
      'MAX_TICKETS_PER_BOOKING is above the database ceiling',
      { ...validEnv, MAX_TICKETS_PER_BOOKING: '1000001' },
      'MAX_TICKETS_PER_BOOKING',
    ],
    [
      'MAX_TICKETS_PER_BOOKING is not a whole number',
      { ...validEnv, MAX_TICKETS_PER_BOOKING: '2.5' },
      'MAX_TICKETS_PER_BOOKING',
    ],
    ['PORT is not a number', { ...validEnv, PORT: 'abc' }, 'PORT'],
    ['PORT is out of range', { ...validEnv, PORT: '70000' }, 'PORT'],
    ['NODE_ENV is unknown', { ...validEnv, NODE_ENV: 'staging' }, 'NODE_ENV'],
    ['DB_POOL_MAX is 0', { ...validEnv, DB_POOL_MAX: '0' }, 'DB_POOL_MAX'],
    ['LIVE_MAX_STREAMS is 0', { ...validEnv, LIVE_MAX_STREAMS: '0' }, 'LIVE_MAX_STREAMS'],
    [
      'LIVE_MAX_STREAMS_PER_USER is 0',
      { ...validEnv, LIVE_MAX_STREAMS_PER_USER: '0' },
      'LIVE_MAX_STREAMS_PER_USER',
    ],
    [
      'LIVE_STREAM_MAX_SECONDS is 0',
      { ...validEnv, LIVE_STREAM_MAX_SECONDS: '0' },
      'LIVE_STREAM_MAX_SECONDS',
    ],
    [
      'WAITLIST_MAX_ACTIVE_PER_USER is 0',
      { ...validEnv, WAITLIST_MAX_ACTIVE_PER_USER: '0' },
      'WAITLIST_MAX_ACTIVE_PER_USER',
    ],
    [
      'WAITLIST_NOTIFICATION_MINUTES is above a day',
      { ...validEnv, WAITLIST_NOTIFICATION_MINUTES: '1441' },
      'WAITLIST_NOTIFICATION_MINUTES',
    ],
    ['WORKER_BATCH_SIZE is 0', { ...validEnv, WORKER_BATCH_SIZE: '0' }, 'WORKER_BATCH_SIZE'],
    ['WORKER_ENABLED is not a boolean', { ...validEnv, WORKER_ENABLED: 'yes' }, 'WORKER_ENABLED'],
    [
      'WORKER_POLL_INTERVAL_MS is below 100',
      { ...validEnv, WORKER_POLL_INTERVAL_MS: '50' },
      'WORKER_POLL_INTERVAL_MS',
    ],
    [
      'WORKER_STOP_TIMEOUT_MS leaves under 1 s of the 10 s shutdown grace for HTTP',
      { ...validEnv, WORKER_STOP_TIMEOUT_MS: '8001' },
      'WORKER_STOP_TIMEOUT_MS',
    ],
    [
      'ANALYTICS_MAX_RANGE_DAYS is 0',
      { ...validEnv, ANALYTICS_MAX_RANGE_DAYS: '0' },
      'ANALYTICS_MAX_RANGE_DAYS',
    ],
    [
      'ANALYTICS_MAX_RANGE_DAYS is above ten years',
      { ...validEnv, ANALYTICS_MAX_RANGE_DAYS: '3661' },
      'ANALYTICS_MAX_RANGE_DAYS',
    ],
    [
      'NOTIFICATION_MAX_ATTEMPTS is above 20 (the database limit)',
      { ...validEnv, NOTIFICATION_MAX_ATTEMPTS: '21' },
      'NOTIFICATION_MAX_ATTEMPTS',
    ],
    [
      'RESEND_MAX_PER_SECOND is 0',
      { ...validEnv, RESEND_MAX_PER_SECOND: '0' },
      'RESEND_MAX_PER_SECOND',
    ],
    [
      'the lease is not longer than the send timeout',
      { ...validEnv, WORKER_LEASE_SECONDS: '10', EMAIL_SEND_TIMEOUT_MS: '10000' },
      'WORKER_LEASE_SECONDS',
    ],
    [
      'the retry cap is below the retry base',
      { ...validEnv, NOTIFICATION_RETRY_BASE_SECONDS: '120', NOTIFICATION_RETRY_MAX_SECONDS: '60' },
      'NOTIFICATION_RETRY_MAX_SECONDS',
    ],
    ['DB_POOL_MAX is above 100', { ...validEnv, DB_POOL_MAX: '101' }, 'DB_POOL_MAX'],
    [
      'DB_POOL_TIMEOUT_MS is below 100',
      { ...validEnv, DB_POOL_TIMEOUT_MS: '50' },
      'DB_POOL_TIMEOUT_MS',
    ],
    [
      'DB_LOCK_TIMEOUT_MS is below 100',
      { ...validEnv, DB_LOCK_TIMEOUT_MS: '0' },
      'DB_LOCK_TIMEOUT_MS',
    ],
    [
      'DB_STATEMENT_TIMEOUT_MS is above 60000',
      { ...validEnv, DB_STATEMENT_TIMEOUT_MS: '60001' },
      'DB_STATEMENT_TIMEOUT_MS',
    ],
  ])('rejects configuration when %s', (_case, source, variable) => {
    expect(() => parseEnv(source)).toThrow(ConfigError);
    expect(() => parseEnv(source)).toThrow(variable);
  });

  describe('email provider (ADR-023)', () => {
    const resend = {
      ...validEnv,
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_test_key_not_real',
      EMAIL_FROM_ADDRESS: 'tickets@example.com',
    };

    it('accepts Resend with a key, a sender and a reply-to address', () => {
      expect(
        parseEnv({
          ...resend,
          EMAIL_FROM_NAME: 'City Tickets',
          EMAIL_REPLY_TO: 'help@example.com',
        }),
      ).toMatchObject({
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_test_key_not_real',
        EMAIL_FROM_ADDRESS: 'tickets@example.com',
        EMAIL_FROM_NAME: 'City Tickets',
        EMAIL_REPLY_TO: 'help@example.com',
      });
    });

    it('allows the log provider outside production', () => {
      expect(parseEnv({ ...validEnv, NODE_ENV: 'test' }).EMAIL_PROVIDER).toBe('log');
    });

    it.each([
      ['Resend has no API key', { ...resend, RESEND_API_KEY: undefined }, 'RESEND_API_KEY'],
      [
        'Resend has no sender address',
        { ...resend, EMAIL_FROM_ADDRESS: undefined },
        'EMAIL_FROM_ADDRESS',
      ],
      [
        'production uses the log provider',
        { ...validEnv, NODE_ENV: 'production' },
        'EMAIL_PROVIDER',
      ],
      ['the provider is unknown', { ...validEnv, EMAIL_PROVIDER: 'smtp' }, 'EMAIL_PROVIDER'],
      [
        'the sender address is not an email',
        { ...resend, EMAIL_FROM_ADDRESS: 'tickets' },
        'EMAIL_FROM_ADDRESS',
      ],
      [
        'the reply-to address is not an email',
        { ...resend, EMAIL_REPLY_TO: 'help' },
        'EMAIL_REPLY_TO',
      ],
      [
        'the sender name could forge an address',
        { ...resend, EMAIL_FROM_NAME: 'Tickets <boss@example.com>' },
        'EMAIL_FROM_NAME',
      ],
    ])('rejects email settings when %s', (_case, source, variable) => {
      expect(() => parseEnv(source)).toThrow(ConfigError);
      expect(() => parseEnv(source)).toThrow(variable);
    });

    it('never echoes the API key in the error message', () => {
      expect(() =>
        parseEnv({ ...resend, RESEND_API_KEY: 're_topsecret', EMAIL_FROM_ADDRESS: 'nope' }),
      ).toThrow(
        expect.objectContaining({
          message: expect.not.stringContaining('topsecret') as unknown,
        }) as Error,
      );
    });
  });

  it('never echoes secret values in the error message', () => {
    const source = {
      ...validEnv,
      DATABASE_URL: 'mysql://user:topsecret@localhost/db',
      JWT_SECRET: 'short-topsecret',
    };
    expect(() => parseEnv(source)).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining('topsecret') as unknown,
      }) as Error,
    );
  });
});

describe('deployment settings (ADR-029)', () => {
  const production = {
    ...validEnv,
    NODE_ENV: 'production',
    APP_ORIGIN: 'https://tickets.example.com',
  };

  it('lets production run with log-only email only when explicitly allowed', () => {
    expect(parseEnv({ ...production, ALLOW_LOG_EMAIL_IN_PRODUCTION: 'true' })).toMatchObject({
      EMAIL_PROVIDER: 'log',
      ALLOW_LOG_EMAIL_IN_PRODUCTION: true,
    });
  });

  it.each([
    ['not set', undefined],
    ['false', 'false'],
    ['not a boolean', 'yes'],
  ])('keeps refusing log-only email in production when the setting is %s', (_label, value) => {
    const source = { ...production, ALLOW_LOG_EMAIL_IN_PRODUCTION: value };
    expect(() => parseEnv(source)).toThrow(ConfigError);
    expect(() => parseEnv(source)).toThrow(
      value === 'yes' ? 'ALLOW_LOG_EMAIL_IN_PRODUCTION' : 'EMAIL_PROVIDER',
    );
  });

  it('reads FRONTEND_DIST_DIR, absent by default', () => {
    expect(parseEnv(validEnv).FRONTEND_DIST_DIR).toBeUndefined();
    expect(
      parseEnv({ ...validEnv, FRONTEND_DIST_DIR: '/app/frontend/dist' }).FRONTEND_DIST_DIR,
    ).toBe('/app/frontend/dist');
  });

  it('warns at start that no email leaves a production server on log-only email', () => {
    expect(
      configWarnings(parseEnv({ ...production, ALLOW_LOG_EMAIL_IN_PRODUCTION: 'true' })),
    ).toEqual([
      'EMAIL_PROVIDER is log in production: emails are only written to the log, none is sent',
    ]);
    expect(configWarnings(parseEnv(validEnv))).toEqual([]);
  });
});

describe('demo admin login (ADR-030)', () => {
  it('is off by default', () => {
    expect(parseEnv(validEnv)).toMatchObject({ DEMO_ADMIN_LOGIN: false });
  });

  it('turns on with an account email', () => {
    expect(
      parseEnv({
        ...validEnv,
        DEMO_ADMIN_LOGIN: 'true',
        DEMO_ADMIN_EMAIL: 'demo-admin@example.com',
      }),
    ).toMatchObject({ DEMO_ADMIN_LOGIN: true, DEMO_ADMIN_EMAIL: 'demo-admin@example.com' });
  });

  it.each([
    ['without an account email', { DEMO_ADMIN_LOGIN: 'true' }, 'DEMO_ADMIN_EMAIL'],
    [
      'with an invalid email',
      { DEMO_ADMIN_LOGIN: 'true', DEMO_ADMIN_EMAIL: 'admin' },
      'DEMO_ADMIN_EMAIL',
    ],
    ['with a non-boolean switch', { DEMO_ADMIN_LOGIN: 'yes' }, 'DEMO_ADMIN_LOGIN'],
  ])('is rejected %s', (_label, extra, variable) => {
    expect(() => parseEnv({ ...validEnv, ...extra })).toThrow(variable);
  });

  it('warns at start that anyone can log in as admin', () => {
    expect(
      configWarnings(
        parseEnv({
          ...validEnv,
          DEMO_ADMIN_LOGIN: 'true',
          DEMO_ADMIN_EMAIL: 'demo-admin@example.com',
        }),
      ),
    ).toEqual(['DEMO_ADMIN_LOGIN is on: anyone can log in as the demo admin with one click']);
  });
});
