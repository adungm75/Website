import type { Device } from '@app/shared';
import type { PrismaClient } from '../common/prisma';
import type { Answer, Attempt, Prisma, SubmitMethod } from '../generated/prisma/client';
import type { Permutation } from './permutation';

export type AttemptRow = Attempt & { answers: Answer[] };

/** BAI_THI and TRA_LOI. */
export interface AttemptsRepository {
  findById(id: string): Promise<AttemptRow | null>;
  /** The learner's attempts of a session, the latest first. */
  listOf(sessionId: string, learnerId: string, db?: Prisma.TransactionClient): Promise<Attempt[]>;
  /** Holds the attempt until the transaction ends: saves and the submit never overlap. */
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
  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T>;
  create(
    data: {
      sessionId: string;
      learnerId: string;
      attemptNo: number;
      permutation: Permutation;
      device: Device;
      startedAt: Date;
      deadlineAt: Date;
    },
    db: Prisma.TransactionClient,
  ): Promise<Attempt>;
}

export class PrismaAttemptsRepository implements AttemptsRepository {
  constructor(private readonly prisma: PrismaClient) {}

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
      startedAt: Date;
      deadlineAt: Date;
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
        startedAt: data.startedAt,
        deadlineAt: data.deadlineAt,
      },
    });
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

  async openIdsOfSession(sessionId: string): Promise<string[]> {
    const rows = await this.prisma.attempt.findMany({
      where: { examSessionId: sessionId, status: 'dang_lam' },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((row) => row.id);
  }

  transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }
}
