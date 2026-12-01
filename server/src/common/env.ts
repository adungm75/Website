import { z } from 'zod';

/** Providers of the AI assistant (section 8.12). */
export const AI_PROVIDERS = ['mock', 'groq', 'openrouter', 'ollama'] as const;

/** The public origin of the web app, without a trailing slash. */
const originSchema = z.string().transform((value, ctx) => {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  const isOrigin =
    url !== undefined &&
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '';
  if (!isOrigin) {
    ctx.addIssue({ code: 'custom', message: 'must be an origin such as https://thi.example.vn' });
    return z.NEVER;
  }
  return url.origin;
});

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    /** Loopback by default; containers set HOST=0.0.0.0. */
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z
      .string()
      .startsWith('mysql://', 'must look like mysql://user:password@host:port/database')
      .default('mysql://app:app@localhost:3306/thi_trac_nghiem'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),

    /**
     * Where browsers reach the app. Sign-in cookies, OAuth callbacks and links in e-mails are
     * built from it; `https://` switches the session cookie to `Secure`.
     */
    APP_URL: originSchema.default('http://localhost:5173'),
    /** Signs session cookies. */
    BETTER_AUTH_SECRET: z.string().default('dev-only-secret-change-me-before-deploying'),
    /** The account with this e-mail address becomes an administrator once it is verified. */
    ADMIN_EMAIL: z.string().trim().toLowerCase().pipe(z.email()).optional(),

    // External sign-in: a provider without keys is simply not offered (section 8.1).
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    MICROSOFT_CLIENT_ID: z.string().optional(),
    MICROSOFT_CLIENT_SECRET: z.string().optional(),
    /** Only accounts of this Microsoft Entra tenant (the school) may sign in. */
    MICROSOFT_TENANT_ID: z
      .string()
      .refine(
        (tenant) => !['common', 'organizations', 'consumers'].includes(tenant),
        'must be the tenant id of the school, not a multi-tenant endpoint',
      )
      .optional(),

    SMS_PROVIDER: z.enum(['fake']).default('fake'),

    /**
     * Behind a reverse proxy (Caddy in production): how many proxies to trust for the client's
     * address. Unset, the address is the socket's, as in development.
     */
    TRUST_PROXY: z.coerce.number().int().min(1).max(5).optional(),

    /** Web Push (US-37): without both keys push is off; sound and in-web notices remain. */
    VAPID_PUBLIC_KEY: z.string().optional(),
    VAPID_PRIVATE_KEY: z.string().optional(),
    VAPID_SUBJECT: z
      .string()
      .regex(/^(mailto:|https:\/\/)/, 'must start with mailto: or https://')
      .optional()
      .or(z.literal('')),

    /**
     * The teacher's AI assistant (section 8.12). `mock` needs no key and never calls the
     * network; a real provider needs its key (Ollama only its address and model).
     */
    AI_PROVIDER: z.enum(AI_PROVIDERS).default('mock'),
    AI_FALLBACK_PROVIDER: z.enum(AI_PROVIDERS).optional(),
    GROQ_API_KEY: z.string().optional(),
    GROQ_MODEL: z.string().default('openai/gpt-oss-120b'),
    OPENROUTER_API_KEY: z.string().optional(),
    OPENROUTER_MODEL: z.string().default('openai/gpt-oss-20b'),
    OLLAMA_BASE_URL: z.url().default('http://localhost:11434'),
    OLLAMA_MODEL: z.string().optional(),
    AI_DAILY_LIMIT_PER_TEACHER: z.coerce.number().int().min(0).default(50),
    /** A provider silent for this long is given up, and the fallback is tried. */
    AI_TIMEOUT_MS: z.coerce.number().int().min(1000).default(60_000),

    /** Evidence photos (US-39) are kept under `<UPLOAD_DIR>/evidence/`. */
    UPLOAD_DIR: z.string().min(1).default('./uploads'),

    /** Without SMTP_HOST e-mails are written to the server log instead of being sent. */
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    MAIL_FROM: z.string().default('Thi trắc nghiệm <no-reply@demo.local>'),
  })
  .superRefine((env, ctx) => {
    const requireTogether = (given: keyof typeof env, missing: keyof typeof env) => {
      if (env[given] !== undefined && env[missing] === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [missing],
          message: `is required when ${given} is set`,
        });
      }
    };
    requireTogether('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET');
    requireTogether('GOOGLE_CLIENT_SECRET', 'GOOGLE_CLIENT_ID');
    requireTogether('MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET');
    requireTogether('MICROSOFT_CLIENT_SECRET', 'MICROSOFT_CLIENT_ID');
    requireTogether('MICROSOFT_CLIENT_ID', 'MICROSOFT_TENANT_ID');

    // A real provider without its key is a mistake to say at start-up, not at the first call.
    const NEEDS: Record<(typeof AI_PROVIDERS)[number], keyof typeof env | null> = {
      mock: null,
      groq: 'GROQ_API_KEY',
      openrouter: 'OPENROUTER_API_KEY',
      ollama: 'OLLAMA_MODEL',
    };
    for (const key of ['AI_PROVIDER', 'AI_FALLBACK_PROVIDER'] as const) {
      const provider = env[key];
      const needed = provider ? NEEDS[provider] : null;
      if (needed && env[needed] === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [needed],
          message: `is required when ${key} is ${provider}`,
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Development defaults are convenient locally but must never be relied on in production. */
const REQUIRED_IN_PRODUCTION = ['DATABASE_URL', 'APP_URL', 'BETTER_AUTH_SECRET'] as const;
const MIN_PRODUCTION_SECRET_LENGTH = 32;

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
    if (result.data.BETTER_AUTH_SECRET.length < MIN_PRODUCTION_SECRET_LENGTH) {
      throw new Error(
        `BETTER_AUTH_SECRET must be at least ${MIN_PRODUCTION_SECRET_LENGTH} random characters ` +
          'in production (generate one with: openssl rand -base64 32)',
      );
    }
  }

  return result.data;
}
