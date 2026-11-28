import type { Device } from '@app/shared';
import type { PrismaClient } from '../common/prisma';
import type { Answer, Attempt, Prisma } from '../generated/prisma/client';
import type { Permutation } from './permutation';

export type AttemptRow = Attempt & { answers: Answer[] };

/** BAI_THI and TRA_LOI. */
export interface AttemptsRepository {
  findById(id: string): Promise<AttemptRow | null>;
  /** The learner's attempts of a session, the latest first. */
  listOf(sessionId: string, learnerId: string, db?: Prisma.TransactionClient): Promise<Attempt[]>;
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
}
