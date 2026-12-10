import { z } from 'zod';

const secret = z.string().min(32, 'must be at least 32 characters');
const positiveInt = (fallback: number) => z.coerce.number().int().min(1).default(fallback);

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
  })
  .superRefine((env, ctx) => {
    if (env.CSRF_SECRET === env.JWT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['CSRF_SECRET'],
        message: 'must differ from JWT_SECRET',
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
