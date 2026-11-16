import { describe, expect, it } from 'vitest';
import { parseEnv } from './env';

describe('parseEnv', () => {
  it('falls back to development defaults that match .env.example and docker-compose.yml', () => {
    expect(parseEnv({})).toEqual({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 3000,
      DATABASE_URL: 'mysql://app:app@localhost:3306/thi_trac_nghiem',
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

  it('names the offending variable when a value is invalid', () => {
    expect(() => parseEnv({ PORT: 'abc' })).toThrow(/PORT/);
    expect(() => parseEnv({ PORT: '70000' })).toThrow(/PORT/);
    expect(() => parseEnv({ NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
    expect(() => parseEnv({ DATABASE_URL: 'postgres://x' })).toThrow(/DATABASE_URL/);
  });

  it('refuses to start in production on the development database default', () => {
    expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL/);
    expect(
      parseEnv({ NODE_ENV: 'production', DATABASE_URL: 'mysql://u:p@db:3306/thi' }).DATABASE_URL,
    ).toBe('mysql://u:p@db:3306/thi');
  });
});
