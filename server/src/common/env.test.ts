import { describe, expect, it } from 'vitest';
import { parseEnv } from './env';

describe('parseEnv', () => {
  it('falls back to development defaults that match .env.example and docker-compose.yml', () => {
    expect(parseEnv({})).toEqual({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 3000,
      DATABASE_URL: 'mysql://app:app@localhost:3306/thi_trac_nghiem',
      APP_URL: 'http://localhost:5173',
      BETTER_AUTH_SECRET: 'dev-only-secret-change-me-before-deploying',
      SMS_PROVIDER: 'fake',
      UPLOAD_DIR: './uploads',
      SMTP_PORT: 1025,
      MAIL_FROM: 'Thi trắc nghiệm <no-reply@demo.local>',
      AI_PROVIDER: 'mock',
      GROQ_MODEL: 'openai/gpt-oss-120b',
      OPENROUTER_MODEL: 'openai/gpt-oss-20b',
      OLLAMA_BASE_URL: 'http://localhost:11434',
      AI_DAILY_LIMIT_PER_TEACHER: 50,
      AI_TIMEOUT_MS: 60_000,
    });
  });

  it('treats empty values (KEY= in .env) as unset', () => {
    const env = parseEnv({ PORT: '', HOST: '', LOG_LEVEL: '' });
    expect(env.PORT).toBe(3000);
    expect(env.HOST).toBe('127.0.0.1');
    expect(env.LOG_LEVEL).toBeUndefined();
  });

  it('coerces PORT to a number and keeps explicit values', () => {
    const env = parseEnv({ PORT: '4000', HOST: '0.0.0.0', LOG_LEVEL: 'debug' });
    expect(env).toMatchObject({ PORT: 4000, HOST: '0.0.0.0', LOG_LEVEL: 'debug' });
  });

  it('trusts no proxy unless told how many sit in front (Caddy in production)', () => {
    expect(parseEnv({}).TRUST_PROXY).toBeUndefined();
    expect(parseEnv({ TRUST_PROXY: '' }).TRUST_PROXY).toBeUndefined();
    expect(parseEnv({ TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    expect(() => parseEnv({ TRUST_PROXY: 'true' })).toThrow(/TRUST_PROXY/);
  });

  it('names the offending variable when a value is invalid', () => {
    expect(() => parseEnv({ PORT: 'abc' })).toThrow(/PORT/);
    expect(() => parseEnv({ PORT: '70000' })).toThrow(/PORT/);
    expect(() => parseEnv({ NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
    expect(() => parseEnv({ DATABASE_URL: 'postgres://x' })).toThrow(/DATABASE_URL/);
  });

  const PRODUCTION = {
    NODE_ENV: 'production',
    DATABASE_URL: 'mysql://u:p@db:3306/thi',
    APP_URL: 'https://thi.example.edu.vn',
    BETTER_AUTH_SECRET: 'x7Kq2mVz9LpR4tYw8NbC1dFg6HjS3aUe',
  };

  it('refuses to start in production on the development defaults', () => {
    expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow(
      /DATABASE_URL, APP_URL, BETTER_AUTH_SECRET/,
    );
    expect(parseEnv(PRODUCTION).DATABASE_URL).toBe('mysql://u:p@db:3306/thi');
  });

  it('refuses a short or placeholder session secret in production', () => {
    expect(() => parseEnv({ ...PRODUCTION, BETTER_AUTH_SECRET: 'change-me' })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
    // Copying .env.example unchanged must still work on a development machine.
    expect(parseEnv({ BETTER_AUTH_SECRET: 'change-me' }).BETTER_AUTH_SECRET).toBe('change-me');
  });

  it('drops a trailing slash from APP_URL and rejects anything that is not an origin', () => {
    expect(parseEnv({ APP_URL: 'http://localhost:5173/' }).APP_URL).toBe('http://localhost:5173');
    expect(() => parseEnv({ APP_URL: 'localhost:5173' })).toThrow(/APP_URL/);
    expect(() => parseEnv({ APP_URL: 'http://localhost:5173/app' })).toThrow(/APP_URL/);
  });

  it('wants both halves of an OAuth key pair', () => {
    expect(() => parseEnv({ GOOGLE_CLIENT_ID: 'id' })).toThrow(/GOOGLE_CLIENT_SECRET/);
    expect(() => parseEnv({ MICROSOFT_CLIENT_SECRET: 'secret' })).toThrow(/MICROSOFT_CLIENT_ID/);
  });

  it('wants the tenant of the school whenever Microsoft sign-in is configured', () => {
    expect(() =>
      parseEnv({ MICROSOFT_CLIENT_ID: 'id', MICROSOFT_CLIENT_SECRET: 'secret' }),
    ).toThrow(/MICROSOFT_TENANT_ID/);
    // Multi-tenant endpoints would let any organisation in: only a concrete tenant id is allowed.
    expect(() =>
      parseEnv({
        MICROSOFT_CLIENT_ID: 'id',
        MICROSOFT_CLIENT_SECRET: 'secret',
        MICROSOFT_TENANT_ID: 'common',
      }),
    ).toThrow(/MICROSOFT_TENANT_ID/);
  });

  it('lower-cases ADMIN_EMAIL so it compares equal to stored addresses', () => {
    expect(parseEnv({ ADMIN_EMAIL: 'Admin@Demo.Local' }).ADMIN_EMAIL).toBe('admin@demo.local');
  });

  it('only knows the fake SMS provider for now', () => {
    expect(() => parseEnv({ SMS_PROVIDER: 'twilio' })).toThrow(/SMS_PROVIDER/);
  });

  it('answers with the AI mock by default and wants the key of a real provider', () => {
    expect(parseEnv({})).toMatchObject({ AI_PROVIDER: 'mock', AI_DAILY_LIMIT_PER_TEACHER: 50 });
    expect(() => parseEnv({ AI_PROVIDER: 'groq' })).toThrow(/GROQ_API_KEY/);
    expect(() => parseEnv({ AI_FALLBACK_PROVIDER: 'openrouter' })).toThrow(/OPENROUTER_API_KEY/);
    expect(() => parseEnv({ AI_PROVIDER: 'ollama' })).toThrow(/OLLAMA_MODEL/);
    expect(parseEnv({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'k' }).GROQ_MODEL).toBe(
      'openai/gpt-oss-120b',
    );
  });
});
