import type { DraftSource, DraftStatus } from '@app/shared';
import type { PrismaClient } from '../common/prisma';
import type { Prisma } from '../generated/prisma/client';

/** BAN_NHAP as the service reads it. */
export interface DraftRow {
  id: string;
  createdById: string;
  subjectId: string;
  subject: { id: string; code: string; name: string };
  source: DraftSource;
  status: DraftStatus;
  rawData: string | null;
  /** `noi_dung`: the questions as read (`ReadQuestion[]`). */
  content: unknown;
  /** `loi`: their errors (`QuestionError[]`). */
  errors: unknown;
  examId: string | null;
  createdAt: Date;
}

/** BAN_NHAP. */
export interface DraftsRepository {
  create(data: {
    createdById: string;
    subjectId: string;
    source: DraftSource;
    rawData: string | null;
    content: unknown;
    errors: unknown;
    createdAt: Date;
  }): Promise<DraftRow>;
  findById(id: string, db?: Prisma.TransactionClient): Promise<DraftRow | null>;
  /** Drafts of a teacher still waiting for "Tạo đề", newest first. */
  listOpen(createdById: string, limit: number): Promise<DraftRow[]>;
  /** Holds an exclusive lock on the draft until the transaction ends. */
  lock(id: string, db: Prisma.TransactionClient): Promise<void>;
  update(
    id: string,
    data: {
      content?: unknown;
      errors?: unknown;
      rawData?: string;
      status?: DraftStatus;
      examId?: string;
    },
    db?: Prisma.TransactionClient,
  ): Promise<void>;
  /** Hands every draft of one author to another. */
  reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void>;
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;
}

const withSubject = { subject: { select: { id: true, code: true, name: true } } } as const;

/** JSON columns take any JSON value; the service owns their shape. */
const json = (value: unknown) => value as Prisma.InputJsonValue;

export class PrismaDraftsRepository implements DraftsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  create(data: Parameters<DraftsRepository['create']>[0]): Promise<DraftRow> {
    return this.prisma.draft.create({
      data: { ...data, content: json(data.content), errors: json(data.errors) },
      include: withSubject,
    });
  }

  findById(id: string, db: Prisma.TransactionClient = this.prisma): Promise<DraftRow | null> {
    return db.draft.findUnique({ where: { id }, include: withSubject });
  }

  listOpen(createdById: string, limit: number): Promise<DraftRow[]> {
    return this.prisma.draft.findMany({
      where: { createdById, status: 'nhap' },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: withSubject,
    });
  }

  async lock(id: string, db: Prisma.TransactionClient): Promise<void> {
    await db.$queryRaw`SELECT id FROM ban_nhap WHERE id = ${id} FOR UPDATE`;
  }

  async update(
    id: string,
    data: {
      content?: unknown;
      errors?: unknown;
      rawData?: string;
      status?: DraftStatus;
      examId?: string;
    },
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await db.draft.update({
      where: { id },
      data: {
        ...(data.content !== undefined && { content: json(data.content) }),
        ...(data.errors !== undefined && { errors: json(data.errors) }),
        ...(data.rawData !== undefined && { rawData: data.rawData }),
        ...(data.status !== undefined && { status: data.status }),
        ...(data.examId !== undefined && { examId: data.examId }),
      },
    });
  }

  async reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void> {
    await db.draft.updateMany({ where: { createdById: fromId }, data: { createdById: toId } });
  }

  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }
}
