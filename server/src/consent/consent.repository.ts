import type { PrismaClient } from '../common/prisma';

/** One row of DONG_Y as the service reads it. */
export interface ConsentRow {
  id: string;
  grantedAt: Date | null;
  withdrawnAt: Date | null;
  contentVersion: string;
}

/** DONG_Y: the learner's own consent (`ban_than`, given on screen). */
export interface ConsentRepository {
  /** The latest consent the learner gave themselves, of any version. */
  latestOwn(learnerId: string): Promise<ConsentRow | null>;
  createOwn(learnerId: string, version: string, at: Date): Promise<void>;
  /** Marks every consent of the learner still in force as withdrawn. @returns how many. */
  withdrawAll(learnerId: string, at: Date): Promise<number>;
}

export class PrismaConsentRepository implements ConsentRepository {
  constructor(private readonly prisma: PrismaClient) {}

  latestOwn(learnerId: string): Promise<ConsentRow | null> {
    return this.prisma.consent.findFirst({
      where: { learnerId, grantedBy: 'ban_than', grantedAt: { not: null } },
      orderBy: [{ grantedAt: 'desc' }, { id: 'desc' }],
      select: { id: true, grantedAt: true, withdrawnAt: true, contentVersion: true },
    });
  }

  async createOwn(learnerId: string, version: string, at: Date): Promise<void> {
    await this.prisma.consent.create({
      data: {
        learnerId,
        grantedBy: 'ban_than',
        method: 'man_hinh',
        grantedAt: at,
        contentVersion: version,
      },
    });
  }

  async withdrawAll(learnerId: string, at: Date): Promise<number> {
    const { count } = await this.prisma.consent.updateMany({
      where: { learnerId, grantedAt: { not: null }, withdrawnAt: null },
      data: { withdrawnAt: at },
    });
    return count;
  }
}
