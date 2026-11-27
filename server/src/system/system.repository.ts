import type { PrismaClient } from '../common/prisma';

export interface SystemRepository {
  /** Resolves when the database answers a trivial query. */
  ping(): Promise<void>;
}

export class PrismaSystemRepository implements SystemRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async ping(): Promise<void> {
    await this.prisma.$queryRaw`SELECT 1`;
  }
}
