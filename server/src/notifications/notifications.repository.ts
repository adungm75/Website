import type { PrismaClient } from '../common/prisma';
import type { Notification } from '../generated/prisma/client';

export interface NewNotification {
  type: string;
  title: string;
  body: string;
  link: string | null;
}

/** THONG_BAO. */
export interface NotificationsRepository {
  /** One row per recipient, all created at `at`; returned in the order of `recipientIds`. */
  createFor(recipientIds: string[], notice: NewNotification, at: Date): Promise<Notification[]>;
  /** The newest first. */
  listFor(recipientId: string, limit: number): Promise<Notification[]>;
  countUnread(recipientId: string): Promise<number>;
  /** Only the recipient's own; every unread one when `ids` is not given. */
  markRead(recipientId: string, ids?: string[]): Promise<void>;
}

export class PrismaNotificationsRepository implements NotificationsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  createFor(recipientIds: string[], notice: NewNotification, at: Date): Promise<Notification[]> {
    return this.prisma.$transaction(
      recipientIds.map((recipientId) =>
        this.prisma.notification.create({ data: { ...notice, recipientId, createdAt: at } }),
      ),
    );
  }

  listFor(recipientId: string, limit: number): Promise<Notification[]> {
    return this.prisma.notification.findMany({
      where: { recipientId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
  }

  countUnread(recipientId: string): Promise<number> {
    return this.prisma.notification.count({ where: { recipientId, read: false } });
  }

  async markRead(recipientId: string, ids?: string[]): Promise<void> {
    await this.prisma.notification.updateMany({
      where: { recipientId, read: false, ...(ids && { id: { in: ids } }) },
      data: { read: true },
    });
  }
}
