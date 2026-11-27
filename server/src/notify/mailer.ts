import nodemailer from 'nodemailer';
import type { Env } from '../common/env';
import type { Logger } from '../common/logger';

export interface MailMessage {
  to: string;
  subject: string;
  /** Plain text; every e-mail of the system is short and needs no HTML. */
  text: string;
}

/** Adapter for outgoing e-mail (section 3.3): business code never talks to SMTP directly. */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

type MailEnv = Pick<
  Env,
  'NODE_ENV' | 'SMTP_HOST' | 'SMTP_PORT' | 'SMTP_USER' | 'SMTP_PASS' | 'MAIL_FROM'
>;

/** Sends through an SMTP server: Mailpit in development, a real server in production. */
export class SmtpMailer implements Mailer {
  private readonly transport: ReturnType<typeof nodemailer.createTransport>;

  constructor(private readonly env: MailEnv) {
    this.transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }

  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.env.MAIL_FROM, ...message });
  }
}

/**
 * Writes the message to the server log instead, so every flow that mails a code still works on
 * a machine without any mail server. In production only the recipient and subject are logged:
 * a mailed code in a log would let whoever reads it reset someone's password.
 */
export class LogMailer implements Mailer {
  constructor(
    private readonly env: Pick<Env, 'NODE_ENV'>,
    private readonly logger: Logger,
  ) {}

  async send(message: MailMessage): Promise<void> {
    const entry =
      this.env.NODE_ENV === 'production'
        ? { to: message.to, subject: message.subject }
        : { to: message.to, subject: message.subject, text: message.text };
    this.logger.info(entry, 'e-mail not sent (no SMTP_HOST): logged instead');
  }
}

/** Factory: SMTP when `SMTP_HOST` is set, the log otherwise. */
export function createMailer(env: MailEnv, logger: Logger): Mailer {
  return env.SMTP_HOST ? new SmtpMailer(env) : new LogMailer(env, logger);
}
