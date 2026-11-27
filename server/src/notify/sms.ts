import type { Env } from '../common/env';
import type { Logger } from '../common/logger';

export interface SmsMessage {
  /** E.164 phone number. */
  to: string;
  text: string;
}

/** Adapter for text messages (section 3.3); a real carrier can be plugged in later. */
export interface SmsSender {
  send(message: SmsMessage): Promise<void>;
}

/**
 * `SMS_PROVIDER=fake` (the only provider so far) sends nothing: the message, OTP included,
 * goes to the server log, which is where a demo operator reads the code from (section 8.1).
 * In production the text is left out of the log, so a code never sits in a log file.
 */
export class LogSmsSender implements SmsSender {
  constructor(
    private readonly env: Pick<Env, 'NODE_ENV'>,
    private readonly logger: Logger,
  ) {}

  async send(message: SmsMessage): Promise<void> {
    const entry =
      this.env.NODE_ENV === 'production'
        ? { to: message.to }
        : { to: message.to, text: message.text };
    this.logger.info(entry, 'SMS not sent (SMS_PROVIDER=fake): logged instead');
  }
}

/** Factory: picks the sender for `SMS_PROVIDER`; a real carrier adds its own class here. */
export function createSmsSender(
  env: Pick<Env, 'NODE_ENV' | 'SMS_PROVIDER'>,
  logger: Logger,
): SmsSender {
  return new LogSmsSender(env, logger);
}
