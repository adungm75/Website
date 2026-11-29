import type {
  AttemptActionResult,
  AttemptUpdated,
  dismissViolationSchema,
  extraTimeSchema,
  reopenAttemptSchema,
} from '@app/shared';
import type { z } from 'zod';
import type { AttemptsService, ViolationControl } from '../attempts/attempts.service';
import type { AuditLog } from '../common/audit';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import type { Attempt, Prisma } from '../generated/prisma/client';
import type { SessionsService } from '../exams/sessions.service';
import type { Realtime } from '../realtime/relay';
import type { MonitorNotifier } from './monitor-feed';
import type { ProctoringRepository } from './proctoring.repository';

type Actor = Pick<SessionUser, 'id' | 'role'>;

const MINUTE = 60_000;

/**
 * What the teacher of the class does from G8 (US-36): dismiss a violation made by mistake,
 * reopen a stopped attempt, give an attempt more time. Each runs under the attempt's row lock
 * (with the violation state machine), is written to NHAT_KY in the same transaction, and the
 * learner's page hears of it at once.
 */
export class TeacherActionsService {
  constructor(
    private readonly repository: ProctoringRepository,
    private readonly attempts: AttemptsService,
    private readonly sessions: SessionsService,
    private readonly audit: AuditLog,
    private readonly realtime: Realtime,
    private readonly feed: MonitorNotifier,
    private readonly clock: Clock,
  ) {}

  /** One less on the count (criterion 1), never below 0; the attempt's status is unchanged. */
  async dismiss(
    actor: Actor,
    violationId: string,
    input: z.output<typeof dismissViolationSchema>,
  ): Promise<AttemptActionResult> {
    const violation = await this.repository.findViolation(violationId);
    if (!violation) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy vi phạm này.');
    const attempt = await this.watched(actor, violation.attemptId);
    return this.change(attempt, async (locked, control, db, now) => {
      const current = await this.repository.findViolation(violationId, db);
      if (!current?.counted || current.handling === 'da_go') {
        throw new AppError(409, 'NOT_DISMISSABLE', 'Vi phạm này không được tính hoặc đã được gỡ.');
      }
      const reason = input.reason || null;
      await this.repository.dismiss(violationId, { by: actor.id, at: now, reason }, db);
      const count = Math.max(0, locked.violationCount - 1);
      await control.setViolationCount(count);
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'violation.dismiss',
          entity: 'violation',
          entityId: violationId,
          details: { attemptId: locked.id, reason, count },
        },
        db,
      );
      return { ...locked, violationCount: count };
    });
  }

  /**
   * A stopped attempt only (criterion 4); its count stays, so the next violation stops it. Not
   * in a session that was cancelled or has ended, not past its deadline without extra minutes,
   * and not when the learner has started a later attempt (two would be in progress).
   */
  async reopen(
    actor: Actor,
    attemptId: string,
    input: z.output<typeof reopenAttemptSchema>,
  ): Promise<AttemptActionResult> {
    const attempt = await this.watched(actor, attemptId);
    const session = await this.sessions.get(actor, attempt.examSessionId);
    if (session.state === 'da_huy' || session.state === 'da_ket_thuc') {
      throw new AppError(
        409,
        'SESSION_OVER',
        'Ca thi đã kết thúc hoặc đã bị hủy, không mở lại được bài.',
      );
    }
    return this.change(attempt, async (locked, control, db, now) => {
      if (locked.status !== 'bi_dung') {
        throw new AppError(409, 'NOT_STOPPED', 'Chỉ mở lại được bài đã bị dừng.');
      }
      if (await control.hasLaterAttempt()) {
        throw new AppError(409, 'LATER_ATTEMPT', 'Người học đã bắt đầu một lượt làm khác.');
      }
      if (locked.deadlineAt <= now && input.extraMinutes === 0) {
        throw new AppError(409, 'NEEDS_TIME', 'Bài đã hết giờ: hãy cộng thêm phút khi mở lại.');
      }
      // A deadline already past starts again from now; the session's end moves by the real shift.
      const base = Math.max(locked.deadlineAt.getTime(), now.getTime());
      const deadlineAt = new Date(base + input.extraMinutes * MINUTE);
      const shift = Math.ceil((deadlineAt.getTime() - locked.deadlineAt.getTime()) / MINUTE);
      await control.reopen(deadlineAt, shift, now);
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'attempt.reopen',
          entity: 'attempt',
          entityId: locked.id,
          details: { extraMinutes: input.extraMinutes, deadlineAt: deadlineAt.toISOString() },
        },
        db,
      );
      return { ...locked, status: 'dang_lam', deadlineAt };
    });
  }

  async extraTime(
    actor: Actor,
    attemptId: string,
    input: z.output<typeof extraTimeSchema>,
  ): Promise<AttemptActionResult> {
    const attempt = await this.watched(actor, attemptId);
    return this.change(attempt, async (locked, control, db) => {
      if (locked.status !== 'dang_lam') {
        throw new AppError(409, 'ATTEMPT_CLOSED', 'Bài làm này đã kết thúc.');
      }
      const deadlineAt = new Date(locked.deadlineAt.getTime() + input.minutes * MINUTE);
      await control.extend(deadlineAt, input.minutes);
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'attempt.extra_time',
          entity: 'attempt',
          entityId: locked.id,
          details: { minutes: input.minutes, deadlineAt: deadlineAt.toISOString() },
        },
        db,
      );
      return { ...locked, deadlineAt };
    });
  }

  /** The attempt, when the actor teaches its session's class (403 otherwise). */
  private async watched(actor: Actor, attemptId: string): Promise<Attempt> {
    const attempt = await this.attempts.byId(attemptId);
    await this.sessions.get(actor, attempt.examSessionId);
    return attempt;
  }

  /** Runs one action under the lock, then tells the learner and G8. */
  private async change(
    attempt: Attempt,
    work: (
      locked: Attempt,
      control: ViolationControl,
      db: Prisma.TransactionClient,
      now: Date,
    ) => Promise<Attempt>,
  ): Promise<AttemptActionResult> {
    const now = this.clock.now();
    const after = await this.attempts.underViolationLock(attempt.id, (locked, control, db) =>
      work(locked, control, db, now),
    );
    const updated: AttemptUpdated = {
      attemptId: after.id,
      status: after.status,
      count: after.violationCount,
      ...(after.deadlineAt.getTime() !== attempt.deadlineAt.getTime() ||
      after.status !== attempt.status
        ? { deadlineAt: after.deadlineAt.toISOString() }
        : {}),
    };
    try {
      this.realtime.toUser(after.learnerId, 'attempt:updated', updated);
      this.feed.updated(after, now);
    } catch {
      // Best effort: both pages read the attempt again over HTTP.
    }
    return {
      attemptId: after.id,
      status: after.status,
      count: after.violationCount,
      deadlineAt: after.deadlineAt.toISOString(),
    };
  }
}
