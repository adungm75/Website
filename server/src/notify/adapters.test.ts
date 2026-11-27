import { describe, expect, it, vi } from 'vitest';
import { parseEnv } from '../common/env';
import type { Logger } from '../common/logger';
import { createMailer, LogMailer, SmtpMailer } from './mailer';
import { createSmsSender, LogSmsSender } from './sms';

function fakeLogger() {
  const info = vi.fn();
  return { logger: { info } as unknown as Logger, info };
}

const PRODUCTION = {
  NODE_ENV: 'production',
  DATABASE_URL: 'mysql://app:app@localhost:3306/x',
  APP_URL: 'https://thi.example.com',
  BETTER_AUTH_SECRET: 'a-long-random-secret-of-at-least-32-characters',
};

describe('adapter factories', () => {
  it('pick the class that fits the configuration', () => {
    const { logger } = fakeLogger();
    expect(createMailer(parseEnv({ NODE_ENV: 'test' }), logger)).toBeInstanceOf(LogMailer);
    expect(
      createMailer(
        parseEnv({ NODE_ENV: 'test', SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025' }),
        logger,
      ),
    ).toBeInstanceOf(SmtpMailer);
    expect(createSmsSender(parseEnv({ NODE_ENV: 'test' }), logger)).toBeInstanceOf(LogSmsSender);
  });
});

describe('mailer', () => {
  it('writes the whole message to the server log when no SMTP server is configured', async () => {
    const { logger, info } = fakeLogger();
    const mailer = createMailer(parseEnv({ NODE_ENV: 'test' }), logger);

    await mailer.send({ to: 'a@example.com', subject: 'Mã xác minh', text: 'Mã của bạn: 123456' });

    expect(info).toHaveBeenCalledOnce();
    expect(info.mock.calls[0]![0]).toEqual({
      to: 'a@example.com',
      subject: 'Mã xác minh',
      text: 'Mã của bạn: 123456',
    });
  });

  it('never writes the body of a message to the log in production', async () => {
    const { logger, info } = fakeLogger();
    const mailer = createMailer(parseEnv(PRODUCTION), logger);

    await mailer.send({ to: 'a@example.com', subject: 'Mã xác minh', text: 'Mã của bạn: 123456' });

    expect(JSON.stringify(info.mock.calls)).not.toContain('123456');
  });

  it('does not log message bodies when it sends through SMTP', async () => {
    const { logger, info } = fakeLogger();
    // Port 9 (discard) on loopback: nothing listens, so sending fails, and that is the point:
    // the message went to the SMTP transport, not to the log.
    const mailer = createMailer(
      parseEnv({ NODE_ENV: 'test', SMTP_HOST: '127.0.0.1', SMTP_PORT: '9' }),
      logger,
    );
    await expect(
      mailer.send({ to: 'a@example.com', subject: 'Mã xác minh', text: 'Mã của bạn: 123456' }),
    ).rejects.toThrow();
    expect(info).not.toHaveBeenCalled();
  });
});

describe('fake SMS provider', () => {
  it('writes the text message to the server log and sends nothing', async () => {
    const { logger, info } = fakeLogger();
    const sms = createSmsSender(parseEnv({ NODE_ENV: 'test', SMS_PROVIDER: 'fake' }), logger);

    await sms.send({ to: '+84901234567', text: 'Mã OTP của bạn là 654321' });

    expect(info).toHaveBeenCalledOnce();
    expect(info.mock.calls[0]![0]).toEqual({
      to: '+84901234567',
      text: 'Mã OTP của bạn là 654321',
    });
  });
});

describe('fake SMS provider in production', () => {
  it('never writes the text of a message to the log', async () => {
    const { logger, info } = fakeLogger();
    const sms = createSmsSender(parseEnv({ ...PRODUCTION, SMS_PROVIDER: 'fake' }), logger);

    await sms.send({ to: '+84901234567', text: 'Mã OTP của bạn là 654321' });

    expect(JSON.stringify(info.mock.calls)).not.toContain('654321');
  });
});
