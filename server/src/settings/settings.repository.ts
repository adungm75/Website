import type { Prisma } from '../generated/prisma/client';
import type { PrismaClient } from '../common/prisma';

type Db = Pick<Prisma.TransactionClient, 'proctoringSetting'>;

/** `CAU_HINH_GIAM_SAT`: system-wide settings as key and JSON value (section 6). */
export interface SettingsRepository {
  /** With `db`, inside the caller's transaction and holding the row until it ends. */
  get(key: string, db?: Prisma.TransactionClient): Promise<unknown>;
  set(key: string, value: unknown, db?: Db): Promise<void>;
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;
}

export class PrismaSettingsRepository implements SettingsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async get(key: string, db?: Prisma.TransactionClient): Promise<unknown> {
    if (!db) {
      return (await this.prisma.proctoringSetting.findUnique({ where: { key } }))?.value ?? null;
    }
    // Two administrators saving at once: the second waits, so its "before" is the first's.
    const rows = await db.$queryRaw<{ gia_tri: unknown }[]>`
      SELECT gia_tri FROM cau_hinh_giam_sat WHERE khoa = ${key} FOR UPDATE`;
    const value = rows[0]?.gia_tri;
    return typeof value === 'string' ? (JSON.parse(value) as unknown) : (value ?? null);
  }

  async set(key: string, value: unknown, db: Db = this.prisma): Promise<void> {
    const json = value as Prisma.InputJsonValue;
    await db.proctoringSetting.upsert({
      where: { key },
      create: { key, value: json },
      update: { value: json },
    });
  }

  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }
}

export interface AuditRow {
  id: string;
  at: Date;
  action: string;
  entity: string;
  entityId: string | null;
  details: unknown;
  actor: { id: string; name: string; email: string | null } | null;
}

export interface AuditFilter {
  actor?: string;
  action?: string;
  from?: Date;
  to?: Date;
}

/** Reading `NHAT_KY` for Q3; writing goes through `AuditLog`. */
export interface AuditReader {
  page(
    filter: AuditFilter,
    skip: number,
    take: number,
  ): Promise<{ rows: AuditRow[]; total: number }>;
}

export class PrismaAuditReader implements AuditReader {
  constructor(private readonly prisma: PrismaClient) {}

  async page(filter: AuditFilter, skip: number, take: number) {
    // Prisma does not escape LIKE wildcards in `contains`.
    const search = { contains: (filter.actor ?? '').replace(/[\\%_]/g, '\\$&') };
    const where: Prisma.AuditLogWhereInput = {
      ...(filter.action && { action: filter.action }),
      ...((filter.from || filter.to) && {
        at: { ...(filter.from && { gte: filter.from }), ...(filter.to && { lte: filter.to }) },
      }),
      ...(filter.actor && { actor: { OR: [{ name: search }, { email: search }] } }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: { actor: { select: { id: true, name: true, email: true } } },
        orderBy: [{ at: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { rows, total };
  }
}
