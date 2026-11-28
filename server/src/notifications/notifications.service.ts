import {
  INTERNAL_PATH,
  NOTIFICATION_EVENT,
  type NotificationList,
  type NotificationView,
} from '@app/shared';
import type { Clock } from '../common/clock';
import type { Logger } from '../common/logger';
import type { Notification } from '../generated/prisma/client';
import type { Mailer } from '../notify/mailer';
import type { Realtime } from '../realtime/relay';
import type { NewNotification, NotificationsRepository } from './notifications.repository';

/** Who receives a notification; `email` null when the user has no address. */
export interface Recipient {
  id: string;
  email: string | null;
}

/** How many notifications the bell shows. */
const LIST_LIMIT = 30;

function toView(row: Notification): NotificationView {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    read: row.read,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * In-web notifications and their e-mail (section 8.13, US-24). A notification is stored first
 * and then pushed to the open pages of its recipient; e-mail is sent last and a failure there
 * never loses the notification.
 */
export class NotificationsService {
  constructor(
    private readonly repository: NotificationsRepository,
    private readonly realtime: Realtime,
    private readonly mailer: Mailer,
    private readonly clock: Clock,
    private readonly logger: Logger,
    private readonly appUrl: string,
  ) {}

  async notify(
    recipients: Recipient[],
    notice: Omit<NewNotification, 'link'> & { link?: string },
    options: { email?: boolean } = {},
  ): Promise<void> {
    if (recipients.length === 0) return;
    if (notice.link !== undefined && !INTERNAL_PATH.test(notice.link)) {
      throw new Error(`Notification links stay inside the app, got ${notice.link}`);
    }
    const rows = await this.repository.createFor(
      recipients.map((recipient) => recipient.id),
      { ...notice, link: notice.link ?? null },
      this.clock.now(),
    );
    for (const row of rows) this.realtime.toUser(row.recipientId, NOTIFICATION_EVENT, toView(row));
    if (!options.email) return;
    // A whole class at once: one slow or failing address does not hold up the others.
    const text = this.mailText(notice);
    const results = await Promise.allSettled(
      recipients.flatMap((recipient) =>
        recipient.email
          ? [this.mailer.send({ to: recipient.email, subject: notice.title, text })]
          : [],
      ),
    );
    for (const result of results) {
      if (result.status === 'rejected') {
        this.logger.error({ err: result.reason, type: notice.type }, 'notification e-mail failed');
      }
    }
  }

  async list(userId: string): Promise<NotificationList> {
    const [rows, unread] = await Promise.all([
      this.repository.listFor(userId, LIST_LIMIT),
      this.repository.countUnread(userId),
    ]);
    return { items: rows.map(toView), unread };
  }

  markRead(userId: string, ids?: string[]): Promise<void> {
    return this.repository.markRead(userId, ids);
  }

  private mailText(notice: { body: string; link?: string }): string {
    const link = notice.link ? `\n\nXem chi tiết: ${new URL(notice.link, this.appUrl)}` : '';
    return `${notice.body}${link}\n\nĐây là thư tự động, vui lòng không trả lời.`;
  }
}
