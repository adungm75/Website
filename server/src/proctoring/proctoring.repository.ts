import type { ViolationType } from '@app/shared';
import type { PrismaClient } from '../common/prisma';
import type { Prisma } from '../generated/prisma/client';

/** One raw event from the browser, as stored in `VI_PHAM.chi_tiet.events`. */
export interface RawEvent {
  type: ViolationType;
  /** The device's own time; the server dates the event by its clock. */
  clientAt: string;
  [detail: string]: string;
}

/** Raw events kept in one violation; the per-attempt budget keeps groups small anyway. */
export const MAX_RAW_EVENTS = 20;

/** VI_PHAM. Every write runs inside the transaction that holds the attempt row. */
export interface ProctoringRepository {
  /** The latest violation of the attempt that was not dismissed, which an event may join. */
  latestOpen(
    attemptId: string,
    db: Prisma.TransactionClient,
  ): Promise<{ id: string; occurredAt: Date; counted: boolean } | null>;
  create(
    attemptId: string,
    data: {
      type: ViolationType;
      occurredAt: Date;
      counted: boolean;
      level: number | null;
      event: RawEvent;
    },
    db: Prisma.TransactionClient,
  ): Promise<string>;
  /** Every violation of an attempt, newest first, for the teacher's log (US-34). */
  allOf(attemptId: string): Promise<
    {
      id: string;
      type: string;
      counted: boolean;
      level: number | null;
      handling: 'chua' | 'da_go';
      dismissReason: string | null;
      occurredAt: Date;
      details: unknown;
      evidencePath: string | null;
    }[]
  >;
  /** The latest counted violations of a session not dismissed, newest first, with their attempt. */
  recentOfSession(
    sessionId: string,
    limit: number,
  ): Promise<
    {
      id: string;
      type: string;
      level: number | null;
      occurredAt: Date;
      attempt: { id: string; examSessionId: string; learnerId: string; violationCount: number };
    }[]
  >;
  findViolation(
    id: string,
    db?: Prisma.TransactionClient,
  ): Promise<{
    id: string;
    attemptId: string;
    counted: boolean;
    handling: 'chua' | 'da_go';
  } | null>;
  dismiss(
    id: string,
    data: { by: string; at: Date; reason: string | null },
    db: Prisma.TransactionClient,
  ): Promise<void>;
  /** Counted violations not dismissed, oldest first. */
  countedOf(attemptId: string): Promise<
    {
      id: string;
      type: string;
      level: number | null;
      occurredAt: Date;
      evidencePath: string | null;
    }[]
  >;
  /** A violation with its photo and the session of its attempt (US-39). */
  evidenceOf(id: string): Promise<{
    id: string;
    attemptId: string;
    occurredAt: Date;
    evidencePath: string | null;
    attempt: { learnerId: string; examSessionId: string };
  } | null>;
  /** Sets the photo unless one is there already. @returns whether it was set. */
  setEvidence(id: string, path: string): Promise<boolean>;
  /** Undoes `setEvidence` when the file could not be written; forgets a deleted photo. */
  clearEvidence(id: string): Promise<void>;
  /** Photos of violations of terms that have ended (US-42), by id after `afterId`, a batch at a time. */
  evidenceOfEndedTerms(
    limit: number,
    afterId: string | null,
  ): Promise<{ id: string; evidencePath: string }[]>;
  /** For G9 (US-50): the counted violations of every attempt of a session. */
  countedOfSession(
    sessionId: string,
  ): Promise<{ attemptId: string; type: string; handling: 'chua' | 'da_go' }[]>;
  /** For the report of a term (US-50): counted violations not dismissed, per session. */
  standingBySession(sessionIds: string[]): Promise<Map<string, number>>;
  /** Adds a raw event to a violation; `counts` makes it count from now on, with that type. */
  merge(
    id: string,
    data: { event: RawEvent; counts?: { type: ViolationType; level: number } },
    db: Prisma.TransactionClient,
  ): Promise<void>;
}

export class PrismaProctoringRepository implements ProctoringRepository {
  constructor(private readonly prisma: PrismaClient) {}

  countedOfSession(sessionId: string) {
    return this.prisma.violation.findMany({
      where: { counted: true, attempt: { examSessionId: sessionId } },
      select: { attemptId: true, type: true, handling: true },
    });
  }

  async standingBySession(sessionIds: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (sessionIds.length === 0) return counts;
    const rows = await this.prisma.violation.findMany({
      where: { counted: true, handling: 'chua', attempt: { examSessionId: { in: sessionIds } } },
      select: { attempt: { select: { examSessionId: true } } },
    });
    for (const { attempt } of rows) {
      counts.set(attempt.examSessionId, (counts.get(attempt.examSessionId) ?? 0) + 1);
    }
    return counts;
  }

  allOf(attemptId: string) {
    return this.prisma.violation.findMany({
      where: { attemptId },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        type: true,
        counted: true,
        level: true,
        handling: true,
        dismissReason: true,
        occurredAt: true,
        details: true,
        evidencePath: true,
      },
    });
  }

  evidenceOf(id: string) {
    return this.prisma.violation.findUnique({
      where: { id },
      select: {
        id: true,
        attemptId: true,
        occurredAt: true,
        evidencePath: true,
        attempt: { select: { learnerId: true, examSessionId: true } },
      },
    });
  }

  async evidenceOfEndedTerms(
    limit: number,
    afterId: string | null,
  ): Promise<{ id: string; evidencePath: string }[]> {
    const rows = await this.prisma.violation.findMany({
      where: {
        evidencePath: { not: null },
        attempt: { examSession: { classroom: { term: { status: 'da_ket_thuc' } } } },
        ...(afterId ? { id: { gt: afterId } } : {}),
      },
      orderBy: { id: 'asc' },
      select: { id: true, evidencePath: true },
      take: limit,
    });
    return rows.map((row) => ({ id: row.id, evidencePath: row.evidencePath! }));
  }

  async clearEvidence(id: string): Promise<void> {
    await this.prisma.violation.update({ where: { id }, data: { evidencePath: null } });
  }

  async setEvidence(id: string, path: string): Promise<boolean> {
    const { count } = await this.prisma.violation.updateMany({
      where: { id, evidencePath: null },
      data: { evidencePath: path },
    });
    return count === 1;
  }

  recentOfSession(sessionId: string, limit: number) {
    return this.prisma.violation.findMany({
      where: { counted: true, handling: 'chua', attempt: { examSessionId: sessionId } },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: {
        id: true,
        type: true,
        level: true,
        occurredAt: true,
        attempt: {
          select: { id: true, examSessionId: true, learnerId: true, violationCount: true },
        },
      },
    });
  }

  findViolation(id: string, db: Prisma.TransactionClient = this.prisma) {
    return db.violation.findUnique({
      where: { id },
      select: { id: true, attemptId: true, counted: true, handling: true },
    });
  }

  async dismiss(
    id: string,
    data: { by: string; at: Date; reason: string | null },
    db: Prisma.TransactionClient,
  ): Promise<void> {
    await db.violation.update({
      where: { id },
      data: {
        handling: 'da_go',
        dismissedById: data.by,
        dismissedAt: data.at,
        dismissReason: data.reason,
      },
    });
  }

  countedOf(attemptId: string) {
    return this.prisma.violation.findMany({
      where: { attemptId, counted: true, handling: 'chua' },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      select: { id: true, type: true, level: true, occurredAt: true, evidencePath: true },
    });
  }

  latestOpen(attemptId: string, db: Prisma.TransactionClient) {
    return db.violation.findFirst({
      where: { attemptId, handling: 'chua' },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      select: { id: true, occurredAt: true, counted: true },
    });
  }

  async create(
    attemptId: string,
    data: {
      type: ViolationType;
      occurredAt: Date;
      counted: boolean;
      level: number | null;
      event: RawEvent;
    },
    db: Prisma.TransactionClient,
  ): Promise<string> {
    const row = await db.violation.create({
      data: {
        attemptId,
        type: data.type,
        counted: data.counted,
        level: data.level,
        occurredAt: data.occurredAt,
        details: { events: [data.event] } as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    return row.id;
  }

  async merge(
    id: string,
    data: { event: RawEvent; counts?: { type: ViolationType; level: number } },
    db: Prisma.TransactionClient,
  ): Promise<void> {
    const row = await db.violation.findUniqueOrThrow({ where: { id }, select: { details: true } });
    const events = ((row.details as { events?: RawEvent[] } | null)?.events ?? []).slice();
    if (events.length < MAX_RAW_EVENTS) events.push(data.event);
    await db.violation.update({
      where: { id },
      data: {
        details: { events } as unknown as Prisma.InputJsonValue,
        ...(data.counts ? { counted: true, type: data.counts.type, level: data.counts.level } : {}),
      },
    });
  }
}
