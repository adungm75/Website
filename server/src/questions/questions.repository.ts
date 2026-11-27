import type { Difficulty, QuestionSource, QuestionType, StoredQuestion } from '@app/shared';
import type { PrismaClient } from '../common/prisma';
import type { Prisma, Question } from '../generated/prisma/client';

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
  ): Promise<QuestionRow>;
  update(id: string, data: StoredQuestion): Promise<QuestionRow>;
  /** @returns false when the question was already deleted (or never existed). */
  softDelete(
    id: string,
    at: Date,
    db?: Pick<Prisma.TransactionClient, 'question'>,
  ): Promise<boolean>;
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
  ): Promise<QuestionRow> {
    return this.prisma.question.create({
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

  update(id: string, data: StoredQuestion): Promise<QuestionRow> {
    return this.prisma.question.update({ where: { id }, data: columns(data), include: withRefs });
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

  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }
}
