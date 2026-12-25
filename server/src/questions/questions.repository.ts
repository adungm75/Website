import type { Difficulty, QuestionSource, QuestionType, StoredQuestion } from '@app/shared';
import type { PrismaClient } from '../common/prisma';
import { Prisma, type Question } from '../generated/prisma/client';

export type QuestionRow = Question & {
  createdBy: { id: string; name: string };
  _count: { examQuestions: number };
};

export interface QuestionFilter {
  subjectId: string;
  chapter?: string;
  difficulty?: Difficulty;
  type?: QuestionType;
  source?: QuestionSource;
  /** Part of the stem. */
  q?: string;
  page: number;
  pageSize: number;
}

export interface CandidateFilter {
  subjectId: string;
  chapter?: string;
  difficulty?: Difficulty;
  type?: QuestionType;
  exclude: string[];
}

export interface LockedQuestion {
  id: string;
  subjectId: string;
  defaultPoints: number;
  deleted: boolean;
}

/** CAU_HOI. Deleted questions (`xoa_luc` set) are invisible here, except to `softDelete`. */
export interface QuestionsRepository {
  list(filter: QuestionFilter): Promise<{ items: QuestionRow[]; total: number }>;
  /** Chapters used by the questions of a subject, sorted. */
  chapters(subjectId: string): Promise<string[]>;
  findById(id: string): Promise<QuestionRow | null>;
  /** Stems of the questions of a subject, for the duplicate check. */
  stems(subjectId: string): Promise<{ id: string; stem: string }[]>;
  create(
    data: StoredQuestion & {
      subjectId: string;
      source: QuestionSource;
      createdById: string;
      createdAt: Date;
    },
    db?: Prisma.TransactionClient,
  ): Promise<QuestionRow>;
  update(id: string, data: StoredQuestion, db?: Prisma.TransactionClient): Promise<QuestionRow>;
  /** Questions by id, deleted ones too: an exam keeps a question that left the bank. */
  findMany(ids: string[]): Promise<QuestionRow[]>;
  /** Ids of the live questions of a subject that match, except those in `exclude`. */
  candidateIds(filter: CandidateFilter): Promise<string[]>;
  /**
   * Reads questions and holds a shared lock on them until the transaction ends: a question cannot
   * be changed or deleted while an exam is taking it in.
   */
  lockShared(ids: string[], db: Prisma.TransactionClient): Promise<LockedQuestion[]>;
  /** Holds an exclusive lock on a question; an exam taking it in waits until the change is done. */
  lockForUpdate(id: string, db: Prisma.TransactionClient): Promise<void>;
  /** Exams that hold the question. */
  examCount(id: string, db: Prisma.TransactionClient): Promise<number>;
  /** @returns false when the question was already deleted (or never existed). */
  softDelete(
    id: string,
    at: Date,
    db?: Pick<Prisma.TransactionClient, 'question'>,
  ): Promise<boolean>;
  /** Hands every question of one author to another. */
  reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void>;
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;
}

const withRefs = {
  createdBy: { select: { id: true, name: true } },
  _count: { select: { examQuestions: true } },
} as const;

/** The columns of a stored question; JSON parts as Prisma wants them. */
const columns = (question: StoredQuestion) => ({
  type: question.type,
  stem: question.content.stem,
  content: question.content as Prisma.InputJsonValue,
  answerKey: question.answerKey as Prisma.InputJsonValue,
  defaultPoints: question.defaultPoints,
  chapter: question.chapter ?? null,
  difficulty: question.difficulty ?? null,
});

export class PrismaQuestionsRepository implements QuestionsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(filter: QuestionFilter): Promise<{ items: QuestionRow[]; total: number }> {
    const where: Prisma.QuestionWhereInput = {
      subjectId: filter.subjectId,
      deletedAt: null,
      ...(filter.chapter && { chapter: filter.chapter }),
      ...(filter.difficulty && { difficulty: filter.difficulty }),
      ...(filter.type && { type: filter.type }),
      ...(filter.source && { source: filter.source }),
      // `de_bai` has the table collation (utf8mb4_unicode_ci): case and accents do not matter.
      // Prisma passes `%` and `_` through to LIKE as wildcards; "50%" must mean 50%.
      ...(filter.q && { stem: { contains: filter.q.replace(/[\\%_]/g, '\\$&') } }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.question.findMany({
        where,
        include: withRefs,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
      this.prisma.question.count({ where }),
    ]);
    return { items, total };
  }

  async chapters(subjectId: string): Promise<string[]> {
    const rows = await this.prisma.question.findMany({
      where: { subjectId, deletedAt: null, chapter: { not: null } },
      distinct: ['chapter'],
      select: { chapter: true },
      orderBy: { chapter: 'asc' },
    });
    return rows.map((row) => row.chapter!);
  }

  findById(id: string): Promise<QuestionRow | null> {
    return this.prisma.question.findFirst({ where: { id, deletedAt: null }, include: withRefs });
  }

  async stems(subjectId: string): Promise<{ id: string; stem: string }[]> {
    return this.prisma.question.findMany({
      where: { subjectId, deletedAt: null },
      select: { id: true, stem: true },
    });
  }

  create(
    data: StoredQuestion & {
      subjectId: string;
      source: QuestionSource;
      createdById: string;
      createdAt: Date;
    },
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<QuestionRow> {
    return db.question.create({
      data: {
        ...columns(data),
        subjectId: data.subjectId,
        source: data.source,
        createdById: data.createdById,
        createdAt: data.createdAt,
      },
      include: withRefs,
    });
  }

  update(
    id: string,
    data: StoredQuestion,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<QuestionRow> {
    return db.question.update({ where: { id }, data: columns(data), include: withRefs });
  }

  findMany(ids: string[]): Promise<QuestionRow[]> {
    return this.prisma.question.findMany({ where: { id: { in: ids } }, include: withRefs });
  }

  async candidateIds(filter: CandidateFilter): Promise<string[]> {
    const rows = await this.prisma.question.findMany({
      where: {
        subjectId: filter.subjectId,
        deletedAt: null,
        id: { notIn: filter.exclude },
        ...(filter.chapter && { chapter: filter.chapter }),
        ...(filter.difficulty && { difficulty: filter.difficulty }),
        ...(filter.type && { type: filter.type }),
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((row) => row.id);
  }

  async lockShared(ids: string[], db: Prisma.TransactionClient): Promise<LockedQuestion[]> {
    if (ids.length === 0) return [];
    const rows = await db.$queryRaw<
      { id: string; subjectId: string; defaultPoints: number; deletedAt: Date | null }[]
    >`SELECT id, mon_hoc_id AS subjectId, diem_mac_dinh AS defaultPoints, xoa_luc AS deletedAt
      FROM cau_hoi WHERE id IN (${Prisma.join(ids)}) LOCK IN SHARE MODE`;
    return rows.map((row) => ({
      id: row.id,
      subjectId: row.subjectId,
      defaultPoints: Number(row.defaultPoints),
      deleted: row.deletedAt !== null,
    }));
  }

  async lockForUpdate(id: string, db: Prisma.TransactionClient): Promise<void> {
    await db.$queryRaw`SELECT id FROM cau_hoi WHERE id = ${id} FOR UPDATE`;
  }

  async examCount(id: string, db: Prisma.TransactionClient): Promise<number> {
    // A locking read sees the latest committed rows whatever this transaction read before.
    const [row] = await db.$queryRaw<{ count: bigint | number }[]>`
      SELECT COUNT(*) AS count FROM de_thi_cau_hoi WHERE cau_hoi_id = ${id} LOCK IN SHARE MODE`;
    return Number(row?.count ?? 0);
  }

  async softDelete(
    id: string,
    at: Date,
    db: Pick<Prisma.TransactionClient, 'question'> = this.prisma,
  ): Promise<boolean> {
    // Only a live question: of two deletes at the same moment, one does nothing.
    const { count } = await db.question.updateMany({
      where: { id, deletedAt: null },
      data: { deletedAt: at },
    });
    return count === 1;
  }

  async reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void> {
    await db.question.updateMany({ where: { createdById: fromId }, data: { createdById: toId } });
  }

  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }
}
