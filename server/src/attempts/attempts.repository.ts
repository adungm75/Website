import type { Device } from '@app/shared';
import type { PrismaClient } from '../common/prisma';
import type { Answer, Attempt, Prisma, SubmitMethod } from '../generated/prisma/client';
import type { Permutation } from './permutation';

export type AttemptRow = Attempt & { answers: Answer[] };

/** One attempt as G8 shows it (US-34). */
export type MonitorAttemptRow = Attempt & { answered: number };

/** One attempt as G9 needs it (US-50): its learner and the score of each answer. */
export type ReportAttemptRow = Attempt & {
  learner: { id: string; name: string; code: string | null };
  answers: { questionId: string; score: number | null }[];
};

/** The figures of an attempt for the report of a term (US-50). */
export type AttemptFigureRow = Pick<
  Attempt,
  'examSessionId' | 'learnerId' | 'attemptNo' | 'status' | 'score' | 'maxScore'
>;

/** BAI_THI and TRA_LOI. */
export interface AttemptsRepository {
  owner(id: string): Promise<Pick<Attempt, 'learnerId' | 'activeKey'> | null>;
  findById(id: string): Promise<AttemptRow | null>;
  /** The learner's attempts of a session, the latest first. */
  listOf(sessionId: string, learnerId: string, db?: Prisma.TransactionClient): Promise<Attempt[]>;
  transfer(
    id: string,
    data: Pick<Attempt, 'activeKey' | 'device' | 'consentAt'> & {
      transfers: Prisma.InputJsonValue;
    },
    db: Prisma.TransactionClient,
  ): Promise<void>;
  /** Serializes transfers, saves and submission. */
  lock(id: string, db: Prisma.TransactionClient): Promise<Attempt>;
  answersOf(attemptId: string, db: Prisma.TransactionClient): Promise<Answer[]>;
  saveAnswer(
    attemptId: string,
    answer: { questionId: string; response: unknown; savedAt: Date; flagged: boolean },
    db: Prisma.TransactionClient,
  ): Promise<void>;
  setScore(
    attemptId: string,
    questionId: string,
    score: number,
    db: Prisma.TransactionClient,
  ): Promise<void>;
  /** The end of an attempt: submitted (or stopped) and graded. */
  close(
    attemptId: string,
    data: {
      status: 'da_nop' | 'bi_dung';
      submittedAt: Date;
      submitMethod: SubmitMethod;
      score: number;
      maxScore: number;
    },
    db: Prisma.TransactionClient,
  ): Promise<void>;
  /** A learner's attempts that are over (submitted or stopped), the latest first. */
  submittedOf(learnerId: string): Promise<AttemptRow[]>;
  /** Ids of attempts still in progress whose deadline was before `before`. */
  overdueIds(before: Date): Promise<string[]>;
  /** Ids of the attempts of one session that are still in progress. */
  openIdsOfSession(sessionId: string): Promise<string[]>;
  setViolationCount(id: string, count: number, db: Prisma.TransactionClient): Promise<void>;
  /** Back in progress: the submit and its grading are undone, the answers kept. */
  reopen(
    id: string,
    data: { deadlineAt: Date; extraMinutes: number; at: Date },
    db: Prisma.TransactionClient,
  ): Promise<void>;
  extend(
    id: string,
    data: { deadlineAt: Date; extraMinutes: number },
    db: Prisma.TransactionClient,
  ): Promise<void>;
  /**
   * A heartbeat of an attempt in progress: its time, the end of a lost signal, and whether the
   * camera is on (`camera_bat`, shown on G8), when the page says.
   */
  heartbeat(id: string, at: Date, cameraOn?: boolean, activeKey?: string | null): Promise<void>;
  /**
   * Marks, once, every attempt in progress whose last heartbeat (or start, before the first)
   * was before `before`. @returns the ids marked.
   */
  markSignalLost(
    before: Date,
    at: Date,
  ): Promise<{ id: string; examSessionId: string; learnerId: string }[]>;
  /** Every attempt of a session, with how many questions each has answered. */
  ofSession(sessionId: string): Promise<MonitorAttemptRow[]>;
  reportOfSession(sessionId: string): Promise<ReportAttemptRow[]>;
  figuresOfSessions(sessionIds: string[]): Promise<AttemptFigureRow[]>;
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;
  /**
   * Deletes the attempts of some sessions or of one learner, with their answers and
   * violations. @returns their ids.
   */
  deleteOf(
    owner: { sessionIds: string[] } | { learnerId: string },
    db: Prisma.TransactionClient,
  ): Promise<string[]>;
  create(
    data: {
      sessionId: string;
      learnerId: string;
      attemptNo: number;
      permutation: Permutation;
      device: Device;
      activeKey: string;
      startedAt: Date;
      deadlineAt: Date;
      /** The consent that lets the camera run, or null (US-40). */
      consentAt: Date | null;
    },
    db: Prisma.TransactionClient,
  ): Promise<Attempt>;
}

export class PrismaAttemptsRepository implements AttemptsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  owner(id: string) {
    return this.prisma.attempt.findUnique({
      where: { id },
      select: { learnerId: true, activeKey: true },
    });
  }
  findById(id: string): Promise<AttemptRow | null> {
    return this.prisma.attempt.findUnique({ where: { id }, include: { answers: true } });
  }

  listOf(
    sessionId: string,
    learnerId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Attempt[]> {
    return db.attempt.findMany({
      where: { examSessionId: sessionId, learnerId },
      orderBy: { attemptNo: 'desc' },
    });
  }

  create(
    data: {
      sessionId: string;
      learnerId: string;
      attemptNo: number;
      permutation: Permutation;
      device: Device;
      activeKey: string;
      startedAt: Date;
      deadlineAt: Date;
      /** The consent that lets the camera run, or null (US-40). */
      consentAt: Date | null;
    },
    db: Prisma.TransactionClient,
  ): Promise<Attempt> {
    return db.attempt.create({
      data: {
        examSessionId: data.sessionId,
        learnerId: data.learnerId,
        attemptNo: data.attemptNo,
        permutation: data.permutation as unknown as Prisma.InputJsonValue,
        device: data.device,
        activeKey: data.activeKey,
        startedAt: data.startedAt,
        deadlineAt: data.deadlineAt,
        consentAt: data.consentAt,
      },
    });
  }

  async transfer(
    id: string,
    data: Pick<Attempt, 'activeKey' | 'device' | 'consentAt'> & {
      transfers: Prisma.InputJsonValue;
    },
    db: Prisma.TransactionClient,
  ) {
    await db.attempt.update({ where: { id }, data: { ...data, cameraOn: false } });
  }
  async lock(id: string, db: Prisma.TransactionClient): Promise<Attempt> {
    await db.$queryRaw`SELECT id FROM bai_thi WHERE id = ${id} FOR UPDATE`;
    return db.attempt.findUniqueOrThrow({ where: { id } });
  }

  answersOf(attemptId: string, db: Prisma.TransactionClient): Promise<Answer[]> {
    return db.answer.findMany({ where: { attemptId } });
  }

  async saveAnswer(
    attemptId: string,
    answer: { questionId: string; response: unknown; savedAt: Date; flagged: boolean },
    db: Prisma.TransactionClient,
  ): Promise<void> {
    const data = {
      response: answer.response as Prisma.InputJsonValue,
      savedAt: answer.savedAt,
      flagged: answer.flagged,
    };
    await db.answer.upsert({
      where: { attemptId_questionId: { attemptId, questionId: answer.questionId } },
      create: { attemptId, questionId: answer.questionId, ...data },
      update: data,
    });
  }

  async setScore(
    attemptId: string,
    questionId: string,
    score: number,
    db: Prisma.TransactionClient,
  ): Promise<void> {
    await db.answer.update({
      where: { attemptId_questionId: { attemptId, questionId } },
      data: { score },
    });
  }

  async close(
    attemptId: string,
    data: {
      status: 'da_nop' | 'bi_dung';
      submittedAt: Date;
      submitMethod: SubmitMethod;
      score: number;
      maxScore: number;
    },
    db: Prisma.TransactionClient,
  ): Promise<void> {
    await db.attempt.update({ where: { id: attemptId }, data });
  }

  submittedOf(learnerId: string): Promise<AttemptRow[]> {
    return this.prisma.attempt.findMany({
      where: { learnerId, status: { not: 'dang_lam' } },
      include: { answers: true },
      orderBy: [{ submittedAt: 'desc' }, { id: 'asc' }],
    });
  }

  async overdueIds(before: Date): Promise<string[]> {
    const rows = await this.prisma.attempt.findMany({
      where: { status: 'dang_lam', deadlineAt: { lt: before } },
      select: { id: true },
      orderBy: { deadlineAt: 'asc' },
    });
    return rows.map((row) => row.id);
  }

  async deleteOf(
    owner: { sessionIds: string[] } | { learnerId: string },
    db: Prisma.TransactionClient,
  ): Promise<string[]> {
    const where =
      'learnerId' in owner
        ? { learnerId: owner.learnerId }
        : { examSessionId: { in: owner.sessionIds } };
    const rows = await db.attempt.findMany({ where, select: { id: true } });
    await db.attempt.deleteMany({ where });
    return rows.map((row) => row.id);
  }

  async openIdsOfSession(sessionId: string): Promise<string[]> {
    const rows = await this.prisma.attempt.findMany({
      where: { examSessionId: sessionId, status: 'dang_lam' },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((row) => row.id);
  }

  async setViolationCount(id: string, count: number, db: Prisma.TransactionClient): Promise<void> {
    await db.attempt.update({ where: { id }, data: { violationCount: count } });
  }

  async reopen(
    id: string,
    data: { deadlineAt: Date; extraMinutes: number; at: Date },
    db: Prisma.TransactionClient,
  ): Promise<void> {
    await db.attempt.update({
      where: { id },
      data: {
        status: 'dang_lam',
        deadlineAt: data.deadlineAt,
        extraMinutes: data.extraMinutes,
        submittedAt: null,
        submitMethod: null,
        score: null,
        maxScore: null,
        // Counted from the reopening: the old heartbeat would look like a lost signal.
        lastHeartbeatAt: data.at,
        signalLostAt: null,
      },
    });
    await db.answer.updateMany({ where: { attemptId: id }, data: { score: null } });
  }

  async extend(
    id: string,
    data: { deadlineAt: Date; extraMinutes: number },
    db: Prisma.TransactionClient,
  ): Promise<void> {
    await db.attempt.update({
      where: { id },
      data: { deadlineAt: data.deadlineAt, extraMinutes: data.extraMinutes },
    });
  }

  async heartbeat(
    id: string,
    at: Date,
    cameraOn?: boolean,
    activeKey?: string | null,
  ): Promise<void> {
    await this.prisma.attempt.updateMany({
      where: { id, status: 'dang_lam', activeKey },
      data: {
        lastHeartbeatAt: at,
        signalLostAt: null,
        ...(cameraOn === undefined ? {} : { cameraOn }),
      },
    });
  }

  async ofSession(sessionId: string): Promise<MonitorAttemptRow[]> {
    const rows = await this.prisma.attempt.findMany({
      where: { examSessionId: sessionId },
      include: { _count: { select: { answers: true } } },
      orderBy: [{ learnerId: 'asc' }, { attemptNo: 'asc' }],
    });
    return rows.map(({ _count, ...attempt }) => ({ ...attempt, answered: _count.answers }));
  }

  reportOfSession(sessionId: string): Promise<ReportAttemptRow[]> {
    return this.prisma.attempt.findMany({
      where: { examSessionId: sessionId },
      include: {
        learner: { select: { id: true, name: true, code: true } },
        answers: { select: { questionId: true, score: true } },
      },
      orderBy: [{ learnerId: 'asc' }, { attemptNo: 'asc' }],
    });
  }

  async figuresOfSessions(sessionIds: string[]): Promise<AttemptFigureRow[]> {
    if (sessionIds.length === 0) return [];
    return this.prisma.attempt.findMany({
      where: { examSessionId: { in: sessionIds } },
      select: {
        examSessionId: true,
        learnerId: true,
        attemptNo: true,
        status: true,
        score: true,
        maxScore: true,
      },
    });
  }

  async markSignalLost(
    before: Date,
    at: Date,
  ): Promise<{ id: string; examSessionId: string; learnerId: string }[]> {
    const silent: Prisma.AttemptWhereInput = {
      status: 'dang_lam',
      signalLostAt: null,
      OR: [
        { lastHeartbeatAt: { lt: before } },
        { lastHeartbeatAt: null, startedAt: { lt: before } },
      ],
    };
    const rows = await this.prisma.attempt.findMany({ where: silent, select: { id: true } });
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    // Checked again in the update: a heartbeat in between keeps its attempt unmarked.
    await this.prisma.attempt.updateMany({
      where: { ...silent, id: { in: ids } },
      data: { signalLostAt: at },
    });
    return this.prisma.attempt.findMany({
      where: { id: { in: ids }, signalLostAt: at },
      select: { id: true, examSessionId: true, learnerId: true },
    });
  }

  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }
}
