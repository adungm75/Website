import { AppError } from '../common/errors';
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
  /** The most extra minutes given to any attempt of the session, submitted or not. */
  maxExtraMinutes(id: string, db?: Prisma.TransactionClient): Promise<number>;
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
  /** Ids of sessions due for the assign notice: not cancelled, assigned, not closed yet. */
  dueForAssignNotice(now: Date): Promise<string[]>;
  /** Ids of sessions due for the reminder: as above, and opening within `until`. */
  dueForOpenSoonNotice(now: Date, until: Date): Promise<string[]>;
  /**
   * Sets a notice flag only if it is still unset and the notice still due
   * (`UPDATE … WHERE flag = 0 AND <due>`): of two runs at the same moment one gets true, and a
   * session cancelled or moved meanwhile gets nothing. @returns whether this call set it.
   */
  claimNotice(id: string, notice: 'assign' | 'openSoon', now: Date, until: Date): Promise<boolean>;
  /** The reminder is due again (the open time moved). */
  resetOpenSoon(id: string, db: Prisma.TransactionClient): Promise<void>;
  cancel(id: string, at: Date, db: Prisma.TransactionClient): Promise<SessionRow>;
  /** Ids of the sessions of a class or of an exam, each locked until the transaction ends. */
  lockAllOf(
    owner: { classroomId: string } | { examId: string },
    db: Prisma.TransactionClient,
  ): Promise<string[]>;
  delete(ids: string[], db: Prisma.TransactionClient): Promise<void>;
  /** Hands every session one person scheduled to another. */
  reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void>;
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;
}

const withRefs = {
  exam: { select: { id: true, title: true } },
  classroom: {
    select: { id: true, name: true, termId: true, subject: { select: { name: true } } },
  },
} as const;

/** Assigned and still to be started: a session closed already is never announced. */
const dueForAssign = (now: Date): Prisma.ExamSessionWhereInput => ({
  cancelledAt: null,
  closeAt: { gt: now },
  OR: [{ assignAt: null }, { assignAt: { lte: now } }],
});

const dueForOpenSoon = (now: Date, until: Date): Prisma.ExamSessionWhereInput => ({
  ...dueForAssign(now),
  openAt: { gt: now, lte: until },
});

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

  async maxExtraMinutes(id: string, db: Prisma.TransactionClient = this.prisma): Promise<number> {
    const { _max } = await db.attempt.aggregate({
      where: { examSessionId: id },
      _max: { extraMinutes: true },
    });
    return _max.extraMinutes ?? 0;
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

  async create(
    data: SessionData & {
      examId: string;
      classroomId: string;
      createdById: string;
      createdAt: Date;
    },
    db: Prisma.TransactionClient,
  ): Promise<SessionRow> {
    const rows = await db.$queryRaw<
      { id: string }[]
    >`SELECT id FROM lop_hoc WHERE id=${data.classroomId} FOR UPDATE`;
    if (!rows.length) throw new AppError(409, 'CONFLICT', 'Lớp không còn hoạt động.');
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

  async dueForAssignNotice(now: Date): Promise<string[]> {
    const rows = await this.prisma.examSession.findMany({
      where: { assignNotified: false, ...dueForAssign(now) },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async dueForOpenSoonNotice(now: Date, until: Date): Promise<string[]> {
    const rows = await this.prisma.examSession.findMany({
      where: { openSoonNotified: false, ...dueForOpenSoon(now, until) },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async claimNotice(
    id: string,
    notice: 'assign' | 'openSoon',
    now: Date,
    until: Date,
  ): Promise<boolean> {
    const { count } = await this.prisma.examSession.updateMany({
      where:
        notice === 'assign'
          ? { id, assignNotified: false, ...dueForAssign(now) }
          : { id, openSoonNotified: false, ...dueForOpenSoon(now, until) },
      data: notice === 'assign' ? { assignNotified: true } : { openSoonNotified: true },
    });
    return count === 1;
  }

  async resetOpenSoon(id: string, db: Prisma.TransactionClient): Promise<void> {
    await db.examSession.update({ where: { id }, data: { openSoonNotified: false } });
  }

  cancel(id: string, at: Date, db: Prisma.TransactionClient): Promise<SessionRow> {
    return db.examSession.update({
      where: { id },
      data: { cancelledAt: at },
      include: withRefs,
    });
  }

  async lockAllOf(
    owner: { classroomId: string } | { examId: string },
    db: Prisma.TransactionClient,
  ): Promise<string[]> {
    const rows =
      'classroomId' in owner
        ? await db.$queryRaw<
            { id: string }[]
          >`SELECT id FROM ca_thi WHERE lop_id = ${owner.classroomId} FOR UPDATE`
        : await db.$queryRaw<
            { id: string }[]
          >`SELECT id FROM ca_thi WHERE de_thi_id = ${owner.examId} FOR UPDATE`;
    return rows.map((row) => row.id);
  }

  async delete(ids: string[], db: Prisma.TransactionClient): Promise<void> {
    await db.examSession.deleteMany({ where: { id: { in: ids } } });
  }

  async reassign(fromId: string, toId: string, db: Prisma.TransactionClient): Promise<void> {
    await db.examSession.updateMany({
      where: { createdById: fromId },
      data: { createdById: toId },
    });
  }

  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }
}
