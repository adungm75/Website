import type { PrismaClient } from '../common/prisma';

/** One row of DONG_Y as the service reads it. */
export interface ConsentRow {
  id: string;
  grantedAt: Date | null;
  withdrawnAt: Date | null;
  contentVersion: string;
}

/** A parent's row: a request waiting (no `grantedAt`) or a consent given. */
export interface ParentRow extends ConsentRow {
  learnerId: string;
  granterEmail: string | null;
  granterName: string | null;
  tokenExpiresAt: Date | null;
}

/** DONG_Y: the learner's own consent (`ban_than`, on screen) and a parent's (`phu_huynh`, e-mail). */
export interface ConsentRepository {
  /** The latest consent the learner gave themselves, of any version. */
  latestOwn(learnerId: string): Promise<ConsentRow | null>;
  createOwn(learnerId: string, version: string, at: Date): Promise<void>;
  /** Withdraws the learner's own consents still in force. @returns how many. */
  withdrawOwn(learnerId: string, at: Date): Promise<number>;
  /** The learner's name, e-mail and birth date (NGUOI_DUNG). */
  learnerOf(
    learnerId: string,
  ): Promise<{ name: string; email: string | null; birthDate: Date | null } | null>;
  /** The latest parent's consent of this text version still in force. */
  givenParent(learnerId: string, version: string): Promise<ParentRow | null>;
  /** The latest request to a parent still waiting (any version). */
  pendingParent(learnerId: string): Promise<ParentRow | null>;
  /**
   * A new request, with the learner's row locked so that two at once make one: refused (false)
   * when a request waiting expires after `notIfExpiresAfter` (sent too recently). Any request
   * still waiting is removed, so its link stops working.
   */
  replaceParentRequest(
    learnerId: string,
    data: { email: string; tokenHash: string; expiresAt: Date; version: string },
    notIfExpiresAfter: Date,
  ): Promise<boolean>;
  /** The parent row of a token (by its hash), with the learner's name. */
  parentByToken(tokenHash: string): Promise<(ParentRow & { learnerName: string }) | null>;
  /**
   * Records the parent's consent if the request still waits and its link works at `at`.
   * @returns whether it was recorded.
   */
  grantParent(id: string, data: { name: string; relationship: string; at: Date }): Promise<boolean>;
}

const PARENT_FIELDS = {
  id: true,
  learnerId: true,
  grantedAt: true,
  withdrawnAt: true,
  contentVersion: true,
  granterEmail: true,
  granterName: true,
  tokenExpiresAt: true,
} as const;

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

  async withdrawOwn(learnerId: string, at: Date): Promise<number> {
    const { count } = await this.prisma.consent.updateMany({
      where: { learnerId, grantedBy: 'ban_than', grantedAt: { not: null }, withdrawnAt: null },
      data: { withdrawnAt: at },
    });
    return count;
  }

  learnerOf(learnerId: string) {
    return this.prisma.user.findUnique({
      where: { id: learnerId },
      select: { name: true, email: true, birthDate: true },
    });
  }

  givenParent(learnerId: string, version: string): Promise<ParentRow | null> {
    return this.prisma.consent.findFirst({
      where: {
        learnerId,
        grantedBy: 'phu_huynh',
        contentVersion: version,
        grantedAt: { not: null },
        withdrawnAt: null,
      },
      orderBy: [{ grantedAt: 'desc' }, { id: 'desc' }],
      select: PARENT_FIELDS,
    });
  }

  pendingParent(learnerId: string): Promise<ParentRow | null> {
    return this.prisma.consent.findFirst({
      where: { learnerId, grantedBy: 'phu_huynh', grantedAt: null },
      orderBy: [{ tokenExpiresAt: 'desc' }, { id: 'desc' }],
      select: PARENT_FIELDS,
    });
  }

  replaceParentRequest(
    learnerId: string,
    data: { email: string; tokenHash: string; expiresAt: Date; version: string },
    notIfExpiresAfter: Date,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (db) => {
      // One request of a learner at a time: the second waits here, then sees the first.
      await db.$queryRaw`SELECT id FROM nguoi_dung WHERE id = ${learnerId} FOR UPDATE`;
      const recent = await db.consent.count({
        where: {
          learnerId,
          grantedBy: 'phu_huynh',
          grantedAt: null,
          tokenExpiresAt: { gt: notIfExpiresAfter },
        },
      });
      if (recent > 0) return false;
      await db.consent.deleteMany({
        where: { learnerId, grantedBy: 'phu_huynh', grantedAt: null },
      });
      await db.consent.create({
        data: {
          learnerId,
          grantedBy: 'phu_huynh',
          method: 'email',
          granterEmail: data.email,
          tokenHash: data.tokenHash,
          tokenExpiresAt: data.expiresAt,
          contentVersion: data.version,
        },
      });
      return true;
    });
  }

  async parentByToken(tokenHash: string) {
    const row = await this.prisma.consent.findUnique({
      where: { tokenHash },
      select: { ...PARENT_FIELDS, grantedBy: true, learner: { select: { name: true } } },
    });
    if (!row) return null;
    const { learner, grantedBy, ...rest } = row;
    return grantedBy === 'phu_huynh' ? { ...rest, learnerName: learner.name } : null;
  }

  async grantParent(
    id: string,
    data: { name: string; relationship: string; at: Date },
  ): Promise<boolean> {
    const { count } = await this.prisma.consent.updateMany({
      where: { id, grantedAt: null, tokenExpiresAt: { gt: data.at } },
      data: { granterName: data.name, relationship: data.relationship, grantedAt: data.at },
    });
    return count === 1;
  }
}
