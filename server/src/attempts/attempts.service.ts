import {
  START_BLOCK_MESSAGES,
  type AttemptView,
  type Device,
  type PrepareView,
  type StartBlock,
  type StartResult,
} from '@app/shared';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import type { ExamsService } from '../exams/exams.service';
import type { LearnerSessionAccess, SessionsService } from '../exams/sessions.service';
import type { Attempt } from '../generated/prisma/client';
import type { AttemptsRepository } from './attempts.repository';
import type { Permutation, PermutationBuilder } from './permutation';

type Actor = Pick<SessionUser, 'id' | 'role'>;

/** Phones and tablets that say so in their user agent. */
const MOBILE = /Mobi|Android|iPhone|iPad|iPod/i;

/**
 * Taking an exam (H3, H4; US-26): checking whether a learner may start, starting once, and
 * giving back the exam in the attempt's own order without any answer. The device is read by the
 * server from the browser, never chosen by the learner.
 */
export class AttemptsService {
  constructor(
    private readonly repository: AttemptsRepository,
    private readonly sessions: SessionsService,
    private readonly exams: ExamsService,
    private readonly permutations: PermutationBuilder,
    private readonly clock: Clock,
  ) {}

  /** The device of a request, from its user agent. */
  static deviceOf(userAgent: string | undefined): Device {
    return userAgent && MOBILE.test(userAgent) ? 'dien_thoai' : 'may_tinh';
  }

  async prepare(actor: Actor, sessionId: string, userAgent?: string): Promise<PrepareView> {
    const session = await this.sessions.forLearner(actor, sessionId);
    const attempts = await this.repository.listOf(sessionId, actor.id);
    const device = AttemptsService.deviceOf(userAgent);
    const active = attempts.find((attempt) => attempt.status === 'dang_lam');
    const questionCount = await this.exams.questionCount(session.examId);
    return {
      session: {
        id: session.id,
        title: session.title,
        classroomName: session.classroomName,
        subjectName: session.subjectName,
        openAt: session.openAt.toISOString(),
        closeAt: session.closeAt.toISOString(),
        durationMinutes: session.durationMinutes,
        lateFullTime: session.lateFullTime,
        maxAttempts: session.maxAttempts,
        questionCount,
        devices: session.config.devices,
        proctoring: {
          enabled: session.config.proctoring.enabled,
          camera: session.config.proctoring.camera,
          fullscreen: session.config.proctoring.fullscreen,
        },
      },
      state: session.state,
      serverTime: this.clock.now().toISOString(),
      device,
      attemptsUsed: attempts.length,
      activeAttemptId: active?.id ?? null,
      blocked: active ? null : this.blockOf(session, attempts, device),
    };
  }

  /** An attempt in progress is given back; otherwise a new one, if the learner may start. */
  async start(actor: Actor, sessionId: string, userAgent?: string): Promise<StartResult> {
    const device = AttemptsService.deviceOf(userAgent);
    // Checked and read before the lock is taken, so the transaction itself stays short.
    const checked = await this.sessions.forLearner(actor, sessionId);
    const before = await this.repository.listOf(sessionId, actor.id);
    if (!before.some((attempt) => attempt.status === 'dang_lam')) {
      const blocked = this.blockOf(checked, before, device);
      if (blocked) throw this.blockedError(blocked);
    }
    const exam = await this.exams.contentForAttempt(checked.examId);
    return this.sessions.transaction(async (db) => {
      // Locked: of two Start presses at once, the second sees the attempt of the first.
      await this.sessions.lockForAttempt(sessionId, db);
      const session = await this.sessions.reloadForAttempt(checked, db);
      const attempts = await this.repository.listOf(sessionId, actor.id, db);
      const active = attempts.find((attempt) => attempt.status === 'dang_lam');
      if (active) return { attemptId: active.id, resumed: true };
      const blocked = this.blockOf(session, attempts, device);
      if (blocked) throw this.blockedError(blocked);
      const now = this.clock.now();
      const permutation = this.permutations.create(
        exam.map(({ question }) => ({
          id: question.id,
          type: question.type,
          content: question.content,
        })),
        {
          shuffleQuestions: session.config.shuffleQuestions,
          shuffleOptions: session.config.shuffleOptions,
        },
      );
      const attempt = await this.repository.create(
        {
          sessionId,
          learnerId: actor.id,
          attemptNo: (attempts[0]?.attemptNo ?? 0) + 1,
          permutation,
          device,
          startedAt: now,
          deadlineAt: session.schedule.deadline(now),
        },
        db,
      );
      return { attemptId: attempt.id, resumed: false };
    });
  }

  async get(actor: Actor, attemptId: string): Promise<AttemptView> {
    const attempt = await this.repository.findById(attemptId);
    if (!attempt) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài làm này.');
    if (attempt.learnerId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Đây không phải bài làm của bạn.');
    }
    const session = await this.sessions.ofAttempt(attempt.examSessionId);
    const content = await this.exams.contentForAttempt(session.examId);
    const pointsOf = new Map(content.map((item) => [item.question.id, item.points]));
    const shown = this.permutations.arrange(
      content.map(({ question }) => ({
        id: question.id,
        type: question.type,
        content: question.content,
      })),
      attempt.permutation as unknown as Permutation,
    );
    return {
      id: attempt.id,
      sessionId: session.id,
      title: session.title,
      classroomName: session.classroomName,
      attemptNo: attempt.attemptNo,
      maxAttempts: session.maxAttempts,
      status: attempt.status,
      device: attempt.device,
      startedAt: attempt.startedAt.toISOString(),
      deadlineAt: attempt.deadlineAt.toISOString(),
      serverTime: this.clock.now().toISOString(),
      violationCount: attempt.violationCount,
      questions: shown.map((question) => ({
        id: question.id,
        type: question.type,
        content: question.content as Record<string, unknown>,
        points: pointsOf.get(question.id)!,
      })),
      answers: attempt.answers.map((answer) => ({
        questionId: answer.questionId,
        response: answer.response,
        savedAt: answer.savedAt.toISOString(),
        flagged: answer.flagged,
      })),
    };
  }

  /** Why the learner may not start now, or null (section 8.6). */
  private blockOf(
    session: LearnerSessionAccess,
    attempts: Attempt[],
    device: Device,
  ): StartBlock | null {
    if (session.state === 'da_huy') return 'da_huy';
    if (session.state === 'da_giao') return 'chua_mo';
    if (session.state !== 'dang_mo') return 'da_dong';
    if (attempts.length >= session.maxAttempts) return 'het_luot';
    if (session.config.devices === 'chi_may_tinh' && device !== 'may_tinh') return 'sai_thiet_bi';
    return null;
  }

  private blockedError(blocked: StartBlock): AppError {
    return new AppError(409, 'START_BLOCKED', START_BLOCK_MESSAGES[blocked], { reason: blocked });
  }
}
