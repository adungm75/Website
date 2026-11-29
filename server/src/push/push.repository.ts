import type { PrismaClient } from '../common/prisma';
import type { StoredSubscription } from './push-sender';

/** DANG_KY_DAY. */
export interface PushRepository {
  /**
   * One row per endpoint: subscribing again updates the keys. An endpoint of another user is
   * left alone. @returns false then.
   */
  save(userId: string, subscription: StoredSubscription, device: string | null): Promise<boolean>;
  remove(userId: string, endpoint: string): Promise<void>;
  removeEndpoint(endpoint: string): Promise<void>;
  listFor(userIds: string[]): Promise<StoredSubscription[]>;
}

export class PrismaPushRepository implements PushRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async save(userId: string, subscription: StoredSubscription, device: string | null) {
    const existing = await this.prisma.pushSubscription.findUnique({
      where: { endpoint: subscription.endpoint },
      select: { userId: true },
    });
    if (existing && existing.userId !== userId) return false;
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: subscription.endpoint },
      create: { userId, ...subscription, device },
      update: { p256dh: subscription.p256dh, auth: subscription.auth, device },
    });
    return true;
  }

  async remove(userId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
  }

  async removeEndpoint(endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { endpoint } });
  }

  listFor(userIds: string[]): Promise<StoredSubscription[]> {
    return this.prisma.pushSubscription.findMany({
      where: { userId: { in: userIds } },
      select: { endpoint: true, p256dh: true, auth: true },
    });
  }
}
