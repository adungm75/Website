import type { ExamStatus } from '@app/shared';
import type { PrismaClient } from '../common/prisma';
import type { Exam, Prisma } from '../generated/prisma/client';

export type ExamRow = Exam & {
  _count: { sessions: number };
  subject: { id: string; code: string; name: string };
  createdBy: { id: string; name: string };
  /** In exam order. */
  questions: { questionId: string; position: number; points: number }[];
};

export interface ExamItemRow {
  questionId: string;
  points: number;
}

/** DE_THI and DE_THI_CAU_HOI. */
export interface ExamsRepository {
  setArchived(id: string, archived: boolean, now: Date): Promise<boolean>;
  delete(id: string): Promise<void>;
  /** Newest first; every exam when `createdById` is not given. */
  list(filter: { createdById?: string; subjectId?: string }): Promise<ExamRow[]>;
  findById(id: string, db?: Prisma.TransactionClient): Promise<ExamRow | null>;
  /** Holds an exclusive lock on the exam until the transaction ends. */
  lock(id: string, db: Prisma.TransactionClient): Promise<void>;
  /** Of `ids`, the exams a session has opened for by `now` (one cancelled before opening does not count). */
  startedExamIds(ids: string[], now: Date, db?: Prisma.TransactionClient): Promise<Set<string>>;
  create(
    data: {
      subjectId: string;
      title: string;
      description: string | null;
      createdById: string;
      createdAt: Date;
      items?: ExamItemRow[];
      status?: ExamStatus;
    },
    db?: Prisma.TransactionClient,
  ): Promise<ExamRow>;
  update(
    id: string,
    data: { title?: string; description?: string | null; status?: ExamStatus },
    db: Prisma.TransactionClient,
  ): Promise<void>;
  /** Replaces the questions of an exam; their order is their place in `items`. */
  replaceItems(examId: string, items: ExamItemRow[], db: Prisma.TransactionClient): Promise<void>;
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;
}

const withRefs = {
  _count: { select: { sessions: true } },
  subject: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  questions: {
    select: { questionId: true, position: true, points: true },
    orderBy: { position: 'asc' },
  },
} as const;

const positioned = (items: ExamItemRow[]) =>
  items.map((item, index) => ({
    questionId: item.questionId,
    points: item.points,
    position: index + 1,
  }));

export class PrismaExamsRepository implements ExamsRepository {
  constructor(private readonly prisma: PrismaClient) {}
  async setArchived(id: string, archived: boolean, now: Date) {
    return this.prisma.$transaction(async (db) => {
      await db.$queryRaw`SELECT id FROM de_thi WHERE id = ${id} FOR UPDATE`;
      if (
        archived &&
        (await db.examSession.count({
          where: {
            examId: id,
            cancelledAt: null,
            OR: [{ closeAt: { gt: now } }, { attempts: { some: { status: 'dang_lam' } } }],
          },
        }))
      )
        return false;
      await db.exam.update({ where: { id }, data: { archived } });
      return true;
    });
  }
  async delete(id: string) {
    await this.prisma.exam.delete({ where: { id } });
  }

  list(filter: { createdById?: string; subjectId?: string }): Promise<ExamRow[]> {
    return this.prisma.exam.findMany({
      where: {
        ...(filter.createdById && { createdById: filter.createdById }),
        ...(filter.subjectId && { subjectId: filter.subjectId }),
      },
      include: withRefs,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
  }

  findById(id: string, db: Prisma.TransactionClient = this.prisma): Promise<ExamRow | null> {
    return db.exam.findUnique({ where: { id }, include: withRefs });
  }

  async lock(id: string, db: Prisma.TransactionClient): Promise<void> {
    await db.$queryRaw`SELECT id FROM de_thi WHERE id = ${id} FOR UPDATE`;
  }

  async startedExamIds(
    ids: string[],
    now: Date,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await db.examSession.findMany({
      where: {
        examId: { in: ids },
        openAt: { lte: now },
        OR: [{ cancelledAt: null }, { cancelledAt: { gt: this.prisma.examSession.fields.openAt } }],
      },
      select: { examId: true },
      distinct: ['examId'],
    });
    return new Set(rows.map((row) => row.examId));
  }

  create(
    data: {
      subjectId: string;
      title: string;
      description: string | null;
      createdById: string;
      createdAt: Date;
      items?: ExamItemRow[];
      status?: ExamStatus;
    },
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<ExamRow> {
    return db.exam.create({
      data: {
        subjectId: data.subjectId,
        title: data.title,
        description: data.description,
        createdById: data.createdById,
        createdAt: data.createdAt,
        ...(data.status && { status: data.status }),
        ...(data.items && { questions: { create: positioned(data.items) } }),
      },
      include: withRefs,
    });
  }

  async update(
    id: string,
    data: { title?: string; description?: string | null; status?: ExamStatus },
    db: Prisma.TransactionClient,
  ): Promise<void> {
    await db.exam.update({ where: { id }, data });
  }

  async replaceItems(
    examId: string,
    items: ExamItemRow[],
    db: Prisma.TransactionClient,
  ): Promise<void> {
    await db.examQuestion.deleteMany({ where: { examId } });
    await db.examQuestion.createMany({
      data: positioned(items).map((item) => ({ ...item, examId })),
    });
  }

  /**
   * READ COMMITTED: the rows that matter are locked explicitly (FOR UPDATE, LOCK IN SHARE MODE),
   * and without the gap locks of REPEATABLE READ two exams saved at the same moment no longer
   * deadlock on DE_THI_CAU_HOI (they did with three teachers saving at once).
   */
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work, { isolationLevel: 'ReadCommitted' });
  }
}
