import { isIP } from 'node:net';
import { z } from 'zod';

const secret = z.string().min(32, 'must be at least 32 characters');
const positiveInt = (fallback: number) => z.coerce.number().int().min(1).default(fallback);
/** Express's named address ranges (proxy-addr). */
const NAMED_RANGES = new Set(['loopback', 'linklocal', 'uniquelocal']);

/** An IP address, or a subnet narrower than everything ("/0" is refused). */
function isAddressOrSubnet(entry: string): boolean {
  const [address = '', prefix, ...rest] = entry.split('/');
  const version = isIP(address);
  if (version === 0 || rest.length > 0) return false;
  if (prefix === undefined) return true;
  const bits = Number(prefix);
  return /^\d+$/.test(prefix) && bits >= 1 && bits <= (version === 4 ? 32 : 128);
}

/**
 * TRUST_PROXY (ISS-06): which proxies may set the client address via X-Forwarded-For.
 * Empty: nobody (default). A hop count 1-10, or a comma-separated list of addresses, subnets
 * and named ranges. "true", "*" and catch-all subnets are refused: never trust every proxy.
 */
const trustProxy = z
  .string()
  .optional()
  .transform((value, ctx): false | number | string[] => {
    const text = (value ?? '').trim();
    if (text === '') return false;
    if (/^\d+$/.test(text)) {
      const hops = Number(text);
      if (hops >= 1 && hops <= 10) return hops;
    } else {
      const entries = text.split(',').map((entry) => entry.trim());
      if (entries.every((entry) => NAMED_RANGES.has(entry) || isAddressOrSubnet(entry))) {
        return entries;
      }
    }
    ctx.addIssue({
      code: 'custom',
      message: 'must be a hop count 1-10 or trusted proxy addresses',
    });
    return z.NEVER;
  });

/** An unset or empty variable is absent. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const milliseconds = (fallback: number) =>
  z.coerce.number().int().min(100).max(60_000).default(fallback);

/** An exact browser origin: http(s)://host[:port] with nothing after it (ADR-014). */
const origin = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
  } catch {
    return false;
  }
}, 'must be an origin such as http://localhost:5173');

/**
 * Environment configuration, validated once at startup (architecture section 7).
 * Later phases extend this schema with their defensive limits (ADR-015).
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    DATABASE_URL: z.url({
      protocol: /^postgres(ql)?$/,
      error: 'must be a postgresql:// connection URL',
    }),
    JWT_SECRET: secret,
    CSRF_SECRET: secret,
    APP_ORIGIN: origin,
    COOKIE_SECURE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
    AUTH_RATE_LIMIT_MAX: positiveInt(10),
    API_RATE_LIMIT_MAX: positiveInt(300),
    // Defensive capacity limit (ADR-015); its ceiling equals events_seats_available_chk.
    MAX_SEATS_PER_EVENT: z.coerce.number().int().min(1).max(1_000_000_000).default(1_000_000),
    MAX_TICKETS_PER_BOOKING: z.coerce.number().int().min(1).max(1_000_000).default(100_000),
    // Database pool and timeouts (ISS-05): every wait is bounded, so a busy database answers
    // 503 quickly instead of holding connections. Lock waits must end before statements do.
    DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DB_POOL_TIMEOUT_MS: milliseconds(5_000),
    DB_LOCK_TIMEOUT_MS: milliseconds(2_000),
    DB_STATEMENT_TIMEOUT_MS: milliseconds(10_000),
    TRUST_PROXY: trustProxy,
    // Live seat streams (ADR-022): bounded, and re-authenticated by reconnecting.
    LIVE_MAX_STREAMS: positiveInt(1_000),
    LIVE_MAX_STREAMS_PER_USER: positiveInt(5),
    LIVE_STREAM_MAX_SECONDS: positiveInt(900),
    // Waitlist (ADR-024): defensive limit on active entries per account.
    WAITLIST_MAX_ACTIVE_PER_USER: positiveInt(50),
    // A notified customer's window, capped at the event start (AMB-33).
    WAITLIST_NOTIFICATION_MINUTES: z.coerce.number().int().min(1).max(1440).default(30),
    // Background worker (ADR-023): most events or emails one step handles per tick.
    WORKER_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(20),
    // The worker runs inside the API process (ADR-023); off for a process that must not run it.
    WORKER_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
    WORKER_POLL_INTERVAL_MS: milliseconds(5_000),
    // Must leave at least 1 s of server.ts's 10 s shutdown grace for HTTP (shutdown.ts).
    WORKER_STOP_TIMEOUT_MS: z.coerce.number().int().min(100).max(8_000).default(5_000),
    // A claimed notification is taken back after this long (a sender that crashed mid-send).
    WORKER_LEASE_SECONDS: z.coerce.number().int().min(10).max(3600).default(120),
    // Outbox delivery (ADR-023).
    EMAIL_SEND_TIMEOUT_MS: z.coerce.number().int().min(10).max(60_000).default(10_000),
    RESEND_MAX_PER_SECOND: z.coerce.number().int().min(1).max(100).default(2),
    NOTIFICATION_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
    NOTIFICATION_RETRY_BASE_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
    NOTIFICATION_RETRY_MAX_SECONDS: z.coerce.number().int().min(1).max(86_400).default(3600),
    // Admin analytics (ADR-026): longest date range one request may cover, in India days.
    ANALYTICS_MAX_RANGE_DAYS: z.coerce.number().int().min(1).max(3660).default(366),
    // Email (ADR-023): 'log' sends nothing (development, tests); production must use Resend.
    EMAIL_PROVIDER: z.enum(['log', 'resend']).default('log'),
    RESEND_API_KEY: optional(z.string()),
    EMAIL_FROM_ADDRESS: optional(z.email({ error: 'must be an email address' })),
    EMAIL_FROM_NAME: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[^<>"\r\n,;]+$/, 'must not contain < > " , ; or line breaks')
      .default('Event Tickets'),
    EMAIL_REPLY_TO: optional(z.email({ error: 'must be an email address' })),
    /** ADR-029: production may run on log-only email, but only when this says so. */
    ALLOW_LOG_EMAIL_IN_PRODUCTION: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    /** ADR-029: the built frontend to serve from the API's origin; absent = serve none. */
    FRONTEND_DIST_DIR: optional(z.string().trim().min(1)),
    /** ADR-030: a one-click login into the DEMO_ADMIN_EMAIL admin account, for evaluators. */
    DEMO_ADMIN_LOGIN: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    DEMO_ADMIN_EMAIL: optional(z.email({ error: 'must be an email address' })),
  })
  .superRefine((env, ctx) => {
    if (env.CSRF_SECRET === env.JWT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['CSRF_SECRET'],
        message: 'must differ from JWT_SECRET',
      });
    }
    if (env.DB_LOCK_TIMEOUT_MS >= env.DB_STATEMENT_TIMEOUT_MS) {
      ctx.addIssue({
        code: 'custom',
        path: ['DB_LOCK_TIMEOUT_MS'],
        message: 'must be below DB_STATEMENT_TIMEOUT_MS',
      });
    }
    if (env.WORKER_LEASE_SECONDS * 1000 <= env.EMAIL_SEND_TIMEOUT_MS) {
      ctx.addIssue({
        code: 'custom',
        path: ['WORKER_LEASE_SECONDS'],
        message: 'must be longer than EMAIL_SEND_TIMEOUT_MS',
      });
    }
    if (env.NOTIFICATION_RETRY_MAX_SECONDS < env.NOTIFICATION_RETRY_BASE_SECONDS) {
      ctx.addIssue({
        code: 'custom',
        path: ['NOTIFICATION_RETRY_MAX_SECONDS'],
        message: 'must be at least NOTIFICATION_RETRY_BASE_SECONDS',
      });
    }
    if (env.EMAIL_PROVIDER === 'resend') {
      for (const key of ['RESEND_API_KEY', 'EMAIL_FROM_ADDRESS'] as const) {
        if (!env[key]) {
          ctx.addIssue({ code: 'custom', path: [key], message: 'is required with Resend' });
        }
      }
    }
    if (
      env.NODE_ENV === 'production' &&
      env.EMAIL_PROVIDER !== 'resend' &&
      !env.ALLOW_LOG_EMAIL_IN_PRODUCTION
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['EMAIL_PROVIDER'],
        message: 'must be resend in production',
      });
    }
    if (env.DEMO_ADMIN_LOGIN && !env.DEMO_ADMIN_EMAIL) {
      ctx.addIssue({
        code: 'custom',
        path: ['DEMO_ADMIN_EMAIL'],
        message: 'is required with DEMO_ADMIN_LOGIN',
      });
    }
    if (env.NODE_ENV === 'production' && !env.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'must be true in production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Thrown when the environment is invalid. The message names variables, never their values. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

/** Settings that are allowed but worth a line in the start-up log (names only, never values). */
export function configWarnings(env: Env): string[] {
  const warnings: string[] = [];
  if (env.NODE_ENV === 'production' && env.EMAIL_PROVIDER === 'log') {
    warnings.push(
      'EMAIL_PROVIDER is log in production: emails are only written to the log, none is sent',
    );
  }
  if (env.DEMO_ADMIN_LOGIN) {
    warnings.push('DEMO_ADMIN_LOGIN is on: anyone can log in as the demo admin with one click');
  }
  return warnings;
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  return parseConfig(envSchema, source);
}

/** Validates configuration; the error lists variable names only, never their values. */
export function parseConfig<Schema extends z.ZodType>(
  schema: Schema,
  source: Record<string, string | undefined>,
): z.output<Schema> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) =>
        `  - ${issue.path.join('.') || '(root)'}: ${issue.code === 'invalid_type' ? 'is required' : 'is invalid'}`,
    );
    throw new ConfigError(`Invalid environment configuration:\n${problems.join('\n')}`);
  }
  return result.data;
}
