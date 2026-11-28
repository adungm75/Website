import type { PrismaClient } from '../common/prisma';
import type { ExamSession, Prisma } from '../generated/prisma/client';

export type SessionRow = ExamSession & {
  exam: { id: string; title: string };
  classroom: { id: string; name: string; termId: string; subject: { name: string } };
};

/** What the attempts of a session say about its end (US-21). */
export interface AttemptStats {
  activeAttempts: number;
  maxExtraMinutes: number;
}

export interface SessionData {
  title: string;
  assignAt: Date | null;
  openAt: Date;
  closeAt: Date;
  durationMinutes: number;
  lateFullTime: boolean;
  maxAttempts: number;
  config: object;
}

/** CA_THI. */
export interface SessionsRepository {
  /** Sessions of the given classes, the soonest to open first. */
  list(classroomIds: string[]): Promise<SessionRow[]>;
  findById(id: string, db?: Prisma.TransactionClient): Promise<SessionRow | null>;
  /** Holds an exclusive lock on the session until the transaction ends. */
  lock(id: string, db: Prisma.TransactionClient): Promise<void>;
  /** Per session id; a session without attempts in progress is missing. */
  attemptStats(ids: string[], db?: Prisma.TransactionClient): Promise<Map<string, AttemptStats>>;
  /** Attempts of one learner per session id: all of them, and those still in progress. */
  attemptsOf(
    learnerId: string,
    ids: string[],
  ): Promise<Map<string, { total: number; active: number }>>;
  create(
    data: SessionData & {
      examId: string;
      classroomId: string;
      createdById: string;
      createdAt: Date;
    },
    db: Prisma.TransactionClient,
  ): Promise<SessionRow>;
  update(id: string, data: SessionData, db: Prisma.TransactionClient): Promise<SessionRow>;
  cancel(id: string, at: Date, db: Prisma.TransactionClient): Promise<SessionRow>;
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;
}

const withRefs = {
  exam: { select: { id: true, title: true } },
  classroom: {
    select: { id: true, name: true, termId: true, subject: { select: { name: true } } },
  },
} as const;

export class PrismaSessionsRepository implements SessionsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  list(classroomIds: string[]): Promise<SessionRow[]> {
    return this.prisma.examSession.findMany({
      where: { classroomId: { in: classroomIds } },
      include: withRefs,
      orderBy: [{ openAt: 'asc' }, { id: 'asc' }],
    });
  }

  findById(id: string, db: Prisma.TransactionClient = this.prisma): Promise<SessionRow | null> {
    return db.examSession.findUnique({ where: { id }, include: withRefs });
  }

  async lock(id: string, db: Prisma.TransactionClient): Promise<void> {
    await db.$queryRaw`SELECT id FROM ca_thi WHERE id = ${id} FOR UPDATE`;
  }

  async attemptStats(
    ids: string[],
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Map<string, AttemptStats>> {
    if (ids.length === 0) return new Map();
    const groups = await db.attempt.groupBy({
      by: ['examSessionId'],
      where: { examSessionId: { in: ids }, status: 'dang_lam' },
      _count: { _all: true },
      _max: { extraMinutes: true },
    });
    return new Map(
      groups.map((group) => [
        group.examSessionId,
        { activeAttempts: group._count._all, maxExtraMinutes: group._max.extraMinutes ?? 0 },
      ]),
    );
  }

  async attemptsOf(
    learnerId: string,
    ids: string[],
  ): Promise<Map<string, { total: number; active: number }>> {
    const result = new Map<string, { total: number; active: number }>();
    if (ids.length === 0) return result;
    const groups = await this.prisma.attempt.groupBy({
      by: ['examSessionId', 'status'],
      where: { examSessionId: { in: ids }, learnerId },
      _count: { _all: true },
    });
    for (const group of groups) {
      const counts = result.get(group.examSessionId) ?? { total: 0, active: 0 };
      counts.total += group._count._all;
      if (group.status === 'dang_lam') counts.active += group._count._all;
      result.set(group.examSessionId, counts);
    }
    return result;
  }

  create(
    data: SessionData & {
      examId: string;
      classroomId: string;
      createdById: string;
      createdAt: Date;
    },
    db: Prisma.TransactionClient,
  ): Promise<SessionRow> {
    return db.examSession.create({
      data: { ...data, config: data.config as Prisma.InputJsonValue },
      include: withRefs,
    });
  }

  update(id: string, data: SessionData, db: Prisma.TransactionClient): Promise<SessionRow> {
    return db.examSession.update({
      where: { id },
      data: { ...data, config: data.config as Prisma.InputJsonValue },
      include: withRefs,
    });
  }

  cancel(id: string, at: Date, db: Prisma.TransactionClient): Promise<SessionRow> {
    return db.examSession.update({
      where: { id },
      data: { cancelledAt: at },
      include: withRefs,
    });
  }

  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }
}
