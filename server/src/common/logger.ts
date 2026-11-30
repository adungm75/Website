import pino from 'pino';
import type { Env } from './env';

export type Logger = pino.Logger;

/** A request's URL as logged: a photo link carries its signature in the query (US-39). */
export function loggedUrl(url: string): string {
  return url.startsWith('/api/evidence/') ? url.split('?')[0]! : url;
}

export function createLogger(env: Pick<Env, 'NODE_ENV' | 'LOG_LEVEL'>): Logger {
  return pino({
    level: env.LOG_LEVEL ?? (env.NODE_ENV === 'test' ? 'silent' : 'info'),
    // Credentials must never reach the logs (section 11, security).
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      remove: true,
    },
    transport:
      env.NODE_ENV === 'development'
        ? {
            target: 'pino-pretty',
            options: { translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' },
          }
        : undefined,
  });
}
