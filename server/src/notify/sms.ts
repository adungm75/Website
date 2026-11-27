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
export function createSmsSender(
  env: Pick<Env, 'NODE_ENV' | 'SMS_PROVIDER'>,
  logger: Logger,
): SmsSender {
  return {
    async send(message) {
      const entry =
        env.NODE_ENV === 'production' ? { to: message.to } : { to: message.to, text: message.text };
      logger.info(entry, 'SMS not sent (SMS_PROVIDER=fake): logged instead');
    },
  };
}
