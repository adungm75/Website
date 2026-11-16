import type { PrismaClient } from '../common/prisma';

export interface SystemRepository {
  /** Resolves when the database answers a trivial query. */
  ping(): Promise<void>;
}

export function createSystemRepository(prisma: PrismaClient): SystemRepository {
  return {
    async ping() {
      await prisma.$queryRaw`SELECT 1`;
    },
  };
}
