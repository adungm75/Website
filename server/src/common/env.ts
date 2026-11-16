import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** Loopback by default; containers set HOST=0.0.0.0. */
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z
    .string()
    .startsWith('mysql://', 'must look like mysql://user:password@host:port/database')
    .default('mysql://app:app@localhost:3306/thi_trac_nghiem'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
});

export type Env = z.infer<typeof envSchema>;

/** Development defaults are convenient locally but must never be relied on in production. */
const REQUIRED_IN_PRODUCTION = ['DATABASE_URL'] as const;

/**
 * Validates the process environment once at start-up.
 * Empty values (`KEY=` in .env) count as unset so optional integrations simply stay off.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const present = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value !== ''),
  );

  const result = envSchema.safeParse(present);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }

  if (result.data.NODE_ENV === 'production') {
    const missing = REQUIRED_IN_PRODUCTION.filter((key) => !(key in present));
    if (missing.length > 0) {
      throw new Error(
        `Missing environment variables required in production: ${missing.join(', ')}`,
      );
    }
  }

  return result.data;
}
