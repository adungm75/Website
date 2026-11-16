import { describe, expect, it, vi } from 'vitest';
import { parseEnv } from '../common/env';
import type { Logger } from '../common/logger';
import { createMailer } from './mailer';
import { createSmsSender } from './sms';

function fakeLogger() {
  const info = vi.fn();
  return { logger: { info } as unknown as Logger, info };
}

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
