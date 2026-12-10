import { z } from 'zod';

/**
 * Environment configuration, validated once at startup (architecture §7).
 * Later phases extend this schema (JWT/CSRF secrets, cookie settings, limits).
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: 'must be a postgresql:// connection URL',
  }),
});

export type Env = z.infer<typeof envSchema>;

/** Thrown when the environment is invalid. The message names variables, never their values. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) =>
        `  - ${issue.path.join('.') || '(root)'}: ${issue.code === 'invalid_type' ? 'is required' : 'is invalid'}`,
    );
    throw new ConfigError(`Invalid environment configuration:\n${problems.join('\n')}`);
  }
  return result.data;
}
