import type { PushConfig, pushSubscriptionSchema } from '@app/shared';
import type { z } from 'zod';
import type { SessionUser } from '../common/authz';
import { AppError } from '../common/errors';
import type { Logger } from '../common/logger';
import type { PushRepository } from './push.repository';
import type { PushSender } from './push-sender';

type Actor = Pick<SessionUser, 'id' | 'role'>;

/** What a push says; the service worker shows it and opens `url` on a tap. */
export interface PushMessage {
  title: string;
  body: string;
  url: string;
  /** One shown notification per tag: alerts of different learners do not replace each other. */
  tag: string;
}

/** Web Push for teachers (US-37, section 8.13). */
export class PushService {
  constructor(
    private readonly repository: PushRepository,
    private readonly sender: PushSender,
    private readonly logger: Logger,
  ) {}

  config(): PushConfig {
    return { enabled: this.sender.enabled, publicKey: this.sender.publicKey };
  }

  async subscribe(
    actor: Actor,
    input: z.output<typeof pushSubscriptionSchema>,
    device: string | null,
  ): Promise<void> {
    if (!this.sender.enabled) {
      throw new AppError(409, 'PUSH_DISABLED', 'Máy chủ chưa bật thông báo đẩy.');
    }
    const saved = await this.repository.save(
      actor.id,
      { endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth },
      device,
    );
    if (!saved) {
      throw new AppError(409, 'PUSH_TAKEN', 'Đăng ký này đang thuộc về một tài khoản khác.');
    }
  }

  async unsubscribe(actor: Actor, endpoint: string): Promise<void> {
    await this.repository.remove(actor.id, endpoint);
  }

  /** To every device of these users; one that fails does not stop the others. */
  async sendTo(userIds: string[], message: PushMessage): Promise<void> {
    if (!this.sender.enabled || userIds.length === 0) return;
    const payload = JSON.stringify(message);
    const subscriptions = await this.repository.listFor(userIds);
    await Promise.all(
      subscriptions.map(async (subscription) => {
        try {
          if ((await this.sender.send(subscription, payload)) === 'gone') {
            await this.repository.removeEndpoint(subscription.endpoint);
          }
        } catch (error) {
          this.logger.warn({ err: error }, 'a push could not be sent');
        }
      }),
    );
  }
}
