import webPush from 'web-push';
import type { Env } from '../common/env';
import type { Logger } from '../common/logger';

/** A Web Push subscription of a browser, as `PushManager.subscribe` gives it. */
export interface StoredSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Sends one Web Push message; `gone` means the subscription no longer exists (404, 410). */
export interface PushSender {
  readonly enabled: boolean;
  /** The VAPID public key the browser subscribes with; null when push is off. */
  readonly publicKey: string | null;
  send(subscription: StoredSubscription, payload: string): Promise<'sent' | 'gone'>;
}

/** Push with the `web-push` library and the VAPID keys of the environment. */
export class WebPushSender implements PushSender {
  readonly enabled = true;

  constructor(
    readonly publicKey: string,
    private readonly privateKey: string,
    private readonly subject: string,
  ) {}

  async send(subscription: StoredSubscription, payload: string): Promise<'sent' | 'gone'> {
    try {
      await webPush.sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        },
        payload,
        {
          vapidDetails: {
            subject: this.subject,
            publicKey: this.publicKey,
            privateKey: this.privateKey,
          },
          TTL: 300,
          urgency: 'high',
        },
      );
      return 'sent';
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return 'gone';
      throw error;
    }
  }
}

/** Without VAPID keys push is off; the monitor still has its sound and in-web notices. */
export class DisabledPushSender implements PushSender {
  readonly enabled = false;
  readonly publicKey = null;

  async send(): Promise<'sent' | 'gone'> {
    return 'sent';
  }
}

/**
 * Push when both VAPID keys are given and valid. Keys that `web-push` refuses turn push off at
 * start, with a warning, instead of failing at every alert.
 */
export function createPushSender(
  env: Partial<Pick<Env, 'VAPID_PUBLIC_KEY' | 'VAPID_PRIVATE_KEY' | 'VAPID_SUBJECT'>>,
  logger?: Pick<Logger, 'warn'>,
): PushSender {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = env;
  if (!publicKey || !privateKey) return new DisabledPushSender();
  const subject = env.VAPID_SUBJECT || 'mailto:admin@demo.local';
  try {
    webPush.setVapidDetails(subject, publicKey, privateKey);
  } catch (error) {
    logger?.warn({ err: error }, 'the VAPID keys are not valid: Web Push is off');
    return new DisabledPushSender();
  }
  return new WebPushSender(publicKey, privateKey, subject);
}
