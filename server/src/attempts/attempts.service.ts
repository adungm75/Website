import { createHash } from 'node:crypto';
import {
  fillBlankAnswerSchema,
  matchingAnswerSchema,
  multipleChoiceAnswerSchema,
  orderingAnswerSchema,
  SAVE_GRACE_SECONDS,
  SIGNAL_LOST_SECONDS,
  singleChoiceAnswerSchema,
  START_BLOCK_MESSAGES,
  type saveAnswersSchema,
  type SaveAnswersResult,
  type submitSchema,
  type SubmitResult,
  type AttemptView,
  type Device,
  type PrepareView,
  type SessionConfig,
  type StartBlock,
  type StartResult,
} from '@app/shared';
import type { SessionUser } from '../common/authz';
import type { ConsentGate } from '../consent/consent.service';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import type { z } from 'zod';
import type { ExamsService } from '../exams/exams.service';
import type { AttemptQuestion } from '../questions/questions.service';
import type { LearnerSessionAccess, SessionsService } from '../exams/sessions.service';
import type { Attempt, Prisma, SubmitMethod } from '../generated/prisma/client';
import { NoAttemptObserver, type AttemptObserver } from './attempt-observer';
import type {
  AttemptFigureRow,
  AttemptsRepository,
  MonitorAttemptRow,
  ReportAttemptRow,
} from './attempts.repository';
import type { Grader } from './grading/grader';
import type { Permutation, PermutationBuilder } from './permutation';

type Actor = Pick<SessionUser, 'id' | 'role' | 'sessionId'>;
export function examKey(actor: Actor, tab = '') {
  return createHash('sha256')
    .update(JSON.stringify([actor.sessionId, tab]))
    .digest('hex');
}
function assertOwner(attempt: Pick<Attempt, 'activeKey'>, key: string) {
  if (attempt.activeKey !== key)
    throw new AppError(
      409,
      'ATTEMPT_MOVED',
      'Phiên làm bài đã kết thúc. Hãy vào lịch thi để tiếp tục trên thiết bị này.',
    );
}
type ExamContent = Awaited<ReturnType<ExamsService['contentForAttempt']>>;

/** What the proctoring module may change on a locked attempt (US-32, US-36). */
export interface ViolationControl {
  setViolationCount(count: number): Promise<void>;
  /** The 4th counted violation: what was saved is graded and the attempt is `bi_dung`. */
  stop(at: Date): Promise<void>;
  /** A stopped attempt back in progress, until `deadlineAt` (US-36 criterion 2). */
  reopen(deadlineAt: Date, extraMinutes: number, at: Date): Promise<void>;
  /** Whether the learner has started another attempt of the session after this one. */
  hasLaterAttempt(): Promise<boolean>;
  /** More time for an attempt in progress (US-36 criterion 3). */
  extend(deadlineAt: Date, extraMinutes: number): Promise<void>;
}

/** Thrown inside the lock when a stop needs the exam that was not read beforehand. */
class ExamNeeded extends Error {}

const invalid = (path: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', [{ path, message }]);

/** The answer shape of a question's kind (section 7.3). */
function answerSchemaOf(question: AttemptQuestion) {
  switch (question.type) {
    case 'mot_dap_an':
      return singleChoiceAnswerSchema;
    case 'nhieu_dap_an':
      return multipleChoiceAnswerSchema;
    case 'noi_cap':
      return matchingAnswerSchema;
    case 'keo_tha':
      return (question.content as { mode: string }).mode === 'sap_xep'
        ? orderingAnswerSchema
        : fillBlankAnswerSchema;
  }
}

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
    private readonly grader: Grader,
    private readonly consent: ConsentGate,
    private readonly clock: Clock,
    private readonly observer: AttemptObserver = new NoAttemptObserver(),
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
    const consent = await this.consent.forExam(actor.id);
    const proctors = session.config.proctoring.enabled;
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
          ...(session.config.proctoring.countedTypes.includes('11') && { phoneDetection: true }),
        },
      },
      state: session.state,
      serverTime: this.clock.now().toISOString(),
      device,
      attemptsUsed: attempts.length,
      activeAttemptId: active?.id ?? null,
      ...(active && {
        transferVersion: Array.isArray(active.transfers) ? active.transfers.length : 0,
      }),
      blocked: active
        ? session.config.devices === 'chi_may_tinh' && device !== 'may_tinh'
          ? 'sai_thiet_bi'
          : null
        : this.blockOf(session, attempts, device),
      consent: {
        needed: proctors && consent.state === 'chua',
        cameraAllowed: proctors && consent.cameraConsentAt !== null,
        withdrawn: proctors && consent.state === 'da_rut',
        parentNeeded: proctors && consent.state === 'dong_y' && consent.parentNeeded,
        birthDateNeeded: proctors && consent.birthDateNeeded,
      },
    };
  }

  /** An attempt in progress is given back; otherwise a new one, if the learner may start. */
  async start(
    actor: Actor,
    sessionId: string,
    userAgent?: string,
    tab?: string,
    transferVersion?: unknown,
  ): Promise<StartResult> {
    const activeKey = examKey(actor, tab);
    const device = AttemptsService.deviceOf(userAgent);
    // Checked and read before the lock is taken, so the transaction itself stays short.
    const checked = await this.sessions.forLearner(actor, sessionId);
    const before = await this.repository.listOf(sessionId, actor.id);
    // US-40: read once, whether or not an attempt is in progress: it may end meanwhile, and the
    // new attempt made below must not escape the check.
    const consent = checked.config.proctoring.enabled
      ? await this.consent.forExam(actor.id)
      : {
          state: 'dong_y' as const,
          cameraConsentAt: null,
          parentNeeded: false,
          birthDateNeeded: false,
        };
    if (!before.some((attempt) => attempt.status === 'dang_lam')) {
      const blocked = this.blockOf(checked, before, device);
      if (blocked) throw this.blockedError(blocked);
      if (consent.state === 'chua') throw this.consentRequired();
      if (consent.birthDateNeeded) throw this.birthDateRequired();
    }
    const exam = await this.exams.contentForAttempt(checked.examId);
    const result = await this.sessions.transaction(async (db) => {
      // Locked: of two Start presses at once, the second sees the attempt of the first.
      await this.sessions.lockForAttempt(sessionId, db);
      const session = await this.sessions.reloadForAttempt(checked, db);
      const attempts = await this.repository.listOf(sessionId, actor.id, db);
      const active = attempts.find((attempt) => attempt.status === 'dang_lam');
      if (active) {
        if (session.config.devices === 'chi_may_tinh' && device !== 'may_tinh')
          throw this.blockedError('sai_thiet_bi');
        const locked = await this.repository.lock(active.id, db);
        if (locked.status !== 'dang_lam') throw this.submittedError();
        const moved = locked.activeKey !== activeKey || locked.device !== device;
        if (moved) {
          const history = Array.isArray(locked.transfers) ? locked.transfers : [];
          if (history.length !== transferVersion)
            throw new AppError(
              409,
              'TRANSFER_REQUIRED',
              'Phiên thi đã thay đổi. Hãy xác nhận lại để chuyển thiết bị.',
            );
          if (consent.state === 'chua') throw this.consentRequired();
          if (consent.birthDateNeeded) throw this.birthDateRequired();
          await this.repository.transfer(
            active.id,
            {
              activeKey,
              device,
              consentAt: consent.cameraConsentAt,
              transfers: [
                ...history,
                { from: locked.device, to: device, at: this.clock.now().toISOString() },
              ],
            },
            db,
          );
        }
        return { attemptId: active.id, resumed: true, startedAt: active.startedAt, moved };
      }
      if (transferVersion !== undefined) throw this.submittedError();
      const blocked = this.blockOf(session, attempts, device);
      if (blocked) throw this.blockedError(blocked);
      // A proctored exam starts only after the learner agreed (or agreed and withdrew, in which
      // case it runs without the camera).
      if (consent.state === 'chua') throw this.consentRequired();
      if (consent.birthDateNeeded) throw this.birthDateRequired();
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
          activeKey,
          startedAt: now,
          deadlineAt: session.schedule.deadline(now),
          consentAt: consent.cameraConsentAt,
        },
        db,
      );
      return { attemptId: attempt.id, resumed: false, startedAt: now };
    });
    if (result.moved)
      this.observer.transferred?.(
        { id: result.attemptId, examSessionId: sessionId, learnerId: actor.id },
        this.clock.now(),
      );
    if (!result.resumed) {
      this.observer.started(
        { id: result.attemptId, examSessionId: sessionId, learnerId: actor.id },
        result.startedAt,
      );
    }
    return { attemptId: result.attemptId, resumed: result.resumed };
  }

  async checkOwner(actor: Actor, attemptId: string, tab?: string) {
    const attempt = await this.repository.owner(attemptId);
    if (!attempt || attempt.learnerId !== actor.id)
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài làm này.');
    assertOwner(attempt, examKey(actor, tab));
  }
  async get(actor: Actor, attemptId: string, tab?: string): Promise<AttemptView> {
    const attempt = await this.repository.findById(attemptId);
    if (!attempt) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài làm này.');
    if (attempt.learnerId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Đây không phải bài làm của bạn.');
    }
    if (attempt.status === 'dang_lam') assertOwner(attempt, examKey(actor, tab));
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
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
      serverTime: this.clock.now().toISOString(),
      violationCount: attempt.violationCount,
      proctoring: {
        enabled: session.config.proctoring.enabled,
        fullscreen: session.config.proctoring.fullscreen,
        ...(session.config.proctoring.countedTypes.includes('11') && { phoneDetection: true }),
        // Without a consent that lets the camera run when it started, the attempt has none.
        camera: attempt.consentAt ? session.config.proctoring.camera : 'tat',
        thresholds: session.config.proctoring.thresholds,
      },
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

  /**
   * Autosave (US-28): a batch of answers, each kept only when newer than what is stored, so an
   * old answer sent after a network loss never overwrites a newer one. A time from the future
   * (a wrong device clock) is taken as now.
   */
  async saveAnswers(
    actor: Actor,
    attemptId: string,
    input: z.output<typeof saveAnswersSchema>,
    tab?: string,
  ): Promise<SaveAnswersResult> {
    const attempt = await this.owned(actor, attemptId);
    this.refuseIfClosed(attempt);
    const content = await this.contentOf(attempt);
    this.checkAnswers(content, input.answers);
    const now = this.clock.now();
    const stored = await this.repository.transaction(async (db) => {
      const locked = await this.repository.lock(attemptId, db);
      assertOwner(locked, examKey(actor, tab));
      this.refuseIfClosed(locked);
      return this.applyAnswers(locked, input.answers, now, db);
    });
    return { savedAt: now.toISOString(), stored };
  }

  /**
   * Submitting (US-29): the last answers come along, then the attempt is graded and closed in
   * the same transaction. When the page submits after the grace minute, only what was saved in
   * time counts (the background loop would have submitted it by then, section 8.5).
   */
  async submit(
    actor: Actor,
    attemptId: string,
    input: z.output<typeof submitSchema>,
    tab?: string,
  ): Promise<SubmitResult> {
    const attempt = await this.owned(actor, attemptId);
    if (attempt.status !== 'dang_lam') throw this.submittedError();
    const content = await this.contentOf(attempt);
    const now = this.clock.now();
    const answers = this.inGrace(attempt, now) ? (input.answers ?? []) : [];
    this.checkAnswers(content, answers);
    await this.repository.transaction(async (db) => {
      const locked = await this.repository.lock(attemptId, db);
      assertOwner(locked, examKey(actor, tab));
      if (locked.status !== 'dang_lam') throw this.submittedError();
      await this.applyAnswers(locked, answers, now, db);
      await this.finish(locked, content, input.method, now, db);
    });
    this.observer.submitted(attempt, now);
    return { status: 'da_nop', submittedAt: now.toISOString() };
  }

  /**
   * Grades every question on what was saved and closes the attempt. Shared with the background
   * loop (`may_chu`) and the fourth violation (`dung_bai`); the attempt row must be locked.
   */
  async finish(
    attempt: Attempt,
    content: ExamContent,
    method: SubmitMethod,
    at: Date,
    db: Prisma.TransactionClient,
  ): Promise<void> {
    const saved = new Map(
      (await this.repository.answersOf(attempt.id, db)).map((row) => [row.questionId, row]),
    );
    const scores: number[] = [];
    for (const { question, points } of content) {
      const answer = saved.get(question.id);
      const score = this.grader.grade(question, answer?.response, points);
      scores.push(score);
      if (answer) await this.repository.setScore(attempt.id, question.id, score, db);
    }
    await this.repository.close(
      attempt.id,
      {
        status: method === 'dung_bai' ? 'bi_dung' : 'da_nop',
        submittedAt: at,
        submitMethod: method,
        score: this.grader.total(scores),
        maxScore: this.grader.total(content.map((item) => item.points)),
      },
      db,
    );
  }

  /**
   * The background loop (US-23 criterion 3): every attempt still open a minute past its
   * deadline is submitted with what was saved (`cach_nop = may_chu`) and graded. Each is
   * checked again under its lock, so a submit from the page at the same moment wins cleanly.
   * @returns how many were submitted.
   */
  async submitOverdue(
    onError: (attemptId: string, error: unknown) => void = () => undefined,
  ): Promise<number> {
    const now = this.clock.now();
    const before = new Date(now.getTime() - SAVE_GRACE_SECONDS * 1000);
    let submitted = 0;
    for (const id of await this.repository.overdueIds(before)) {
      // One attempt that fails must not hold back the ones after it.
      try {
        const attempt = await this.repository.findById(id);
        if (!attempt) continue;
        const content = await this.contentOf(attempt);
        const done = await this.repository.transaction(async (db) => {
          const locked = await this.repository.lock(id, db);
          if (locked.status !== 'dang_lam' || this.inGrace(locked, now)) return false;
          await this.finish(locked, content, 'may_chu', now, db);
          return true;
        });
        if (done) {
          submitted++;
          this.observer.submitted(attempt, now);
        }
      } catch (error) {
        onError(id, error);
      }
    }
    return submitted;
  }

  /**
   * For `DeletionService`, inside its transaction: the attempts of some sessions or of one
   * learner, answers and violations included. @returns their ids, for the photos on disk.
   */
  deleteOf(
    owner: { sessionIds: string[] } | { learnerId: string },
    db: Prisma.TransactionClient,
  ): Promise<string[]> {
    return this.repository.deleteOf(owner, db);
  }

  /**
   * A cancelled session (decision of 29/11/2026): every attempt still in progress is submitted
   * with what was saved (`cach_nop = may_chu`), not thrown away. Each one is checked again under
   * its lock; one that fails is reported and the rest go on (the deadline loop catches it later).
   * @returns how many were submitted.
   */
  async submitOfSession(
    sessionId: string,
    onError: (attemptId: string, error: unknown) => void = () => undefined,
  ): Promise<number> {
    const now = this.clock.now();
    let submitted = 0;
    for (const id of await this.repository.openIdsOfSession(sessionId)) {
      try {
        const attempt = await this.repository.findById(id);
        if (!attempt) continue;
        const content = await this.contentOf(attempt);
        const done = await this.repository.transaction(async (db) => {
          const locked = await this.repository.lock(id, db);
          if (locked.status !== 'dang_lam') return false;
          await this.finish(locked, content, 'may_chu', now, db);
          return true;
        });
        if (done) {
          submitted++;
          this.observer.submitted(attempt, now);
        }
      } catch (error) {
        onError(id, error);
      }
    }
    return submitted;
  }

  /**
   * For the proctoring module (US-31): the learner's own attempt with its session's proctoring
   * settings, or null when it is not theirs or does not exist (events of it are dropped).
   */
  async forProctoring(
    actor: Actor,
    attemptId: string,
  ): Promise<{ attempt: Attempt; proctoring: SessionConfig['proctoring'] } | null> {
    const attempt = await this.ownAttempt(actor, attemptId);
    if (!attempt) return null;
    const session = await this.sessions.ofAttempt(attempt.examSessionId);
    return { attempt, proctoring: session.config.proctoring };
  }

  /**
   * For the violation state machine (US-32): runs `work` while the attempt row is locked, so
   * that events of one attempt are counted one after the other, and never after a submit.
   * `db` is for the caller's own repository (VI_PHAM); BAI_THI changes only through `control`.
   * A stop grades the exam, which is read before the lock (so the transaction needs no other
   * connection) only once the count has reached 3; if it got there meanwhile, the work is
   * rolled back, the exam read, and the work run once more.
   */
  async underViolationLock<T>(
    attemptId: string,
    work: (attempt: Attempt, control: ViolationControl, db: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const attempt = await this.repository.findById(attemptId);
    if (!attempt) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài làm này.');
    let content = attempt.violationCount >= 3 ? await this.contentOf(attempt) : undefined;
    const run = () =>
      this.repository.transaction(async (db) => {
        const locked = await this.repository.lock(attemptId, db);
        return work(
          locked,
          {
            setViolationCount: (count) => this.repository.setViolationCount(attemptId, count, db),
            stop: async (at) => {
              if (!content) throw new ExamNeeded();
              await this.finish(locked, content, 'dung_bai', at, db);
            },
            reopen: (deadlineAt, extraMinutes, at) =>
              this.repository.reopen(
                attemptId,
                { deadlineAt, extraMinutes: locked.extraMinutes + extraMinutes, at },
                db,
              ),
            hasLaterAttempt: async () =>
              (await this.repository.listOf(locked.examSessionId, locked.learnerId, db)).some(
                (other) => other.attemptNo > locked.attemptNo,
              ),
            extend: (deadlineAt, extraMinutes) =>
              this.repository.extend(
                attemptId,
                { deadlineAt, extraMinutes: locked.extraMinutes + extraMinutes },
                db,
              ),
          },
          db,
        );
      });
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof ExamNeeded)) throw error;
      content = await this.contentOf(attempt);
      return run();
    }
  }

  /** A heartbeat from the exam page (US-31 criterion 4), dated by the server. */
  async heartbeat(
    actor: Actor,
    attemptId: string,
    cameraOn?: boolean,
    key?: string,
  ): Promise<void> {
    const attempt = await this.ownAttempt(actor, attemptId);
    if (!attempt) return;
    // Without a consent to the camera, it is off whatever the page says (US-40, US-41).
    const camera = cameraOn === undefined ? undefined : cameraOn && attempt.consentAt !== null;
    await this.repository.heartbeat(attemptId, this.clock.now(), camera, key);
  }

  /** The learner's own attempt, or null (for messages that are dropped, never answered). */
  private async ownAttempt(actor: Actor, attemptId: string): Promise<Attempt | null> {
    const attempt = await this.repository.findById(attemptId);
    return attempt && attempt.learnerId === actor.id ? attempt : null;
  }

  /**
   * Attempts in progress silent for more than SIGNAL_LOST_SECONDS are marked once
   * (`mat_tin_hieu_luc`). @returns the ids marked now.
   */
  markSignalLost(): Promise<{ id: string; examSessionId: string; learnerId: string }[]> {
    const now = this.clock.now();
    return this.repository.markSignalLost(
      new Date(now.getTime() - SIGNAL_LOST_SECONDS * 1000),
      now,
    );
  }

  private async contentOf(attempt: Attempt): Promise<ExamContent> {
    const session = await this.sessions.ofAttempt(attempt.examSessionId);
    return this.exams.contentForAttempt(session.examId);
  }

  /** Every answer names a question of the exam and has the shape of its kind (section 7.3). */
  private checkAnswers(
    content: ExamContent,
    answers: z.output<typeof saveAnswersSchema>['answers'],
  ): void {
    const questions = new Map(content.map(({ question }) => [question.id, question]));
    answers.forEach((answer, index) => {
      const question = questions.get(answer.questionId);
      if (!question) {
        throw invalid(`answers.${index}.questionId`, 'Câu này không có trong đề.');
      }
      if (!answerSchemaOf(question).safeParse(answer.response).success) {
        throw invalid(`answers.${index}.response`, 'Câu trả lời không đúng dạng của loại câu.');
      }
    });
  }

  /**
   * Stores the answers newer than what the server has; a time from the future is taken as
   * now, and nothing given after the deadline counts. The attempt row must be locked.
   */
  private async applyAnswers(
    attempt: Attempt,
    answers: z.output<typeof saveAnswersSchema>['answers'],
    now: Date,
    db: Prisma.TransactionClient,
  ): Promise<number> {
    const latest = new Map(
      (await this.repository.answersOf(attempt.id, db)).map((row) => [row.questionId, row.savedAt]),
    );
    let count = 0;
    for (const answer of answers) {
      const savedAt = new Date(Math.min(new Date(answer.savedAt).getTime(), now.getTime()));
      // The grace minute makes up for the network, not for more time to answer.
      if (savedAt > attempt.deadlineAt) continue;
      const current = latest.get(answer.questionId);
      if (current && current >= savedAt) continue;
      await this.repository.saveAnswer(
        attempt.id,
        {
          questionId: answer.questionId,
          response: answer.response,
          savedAt,
          flagged: answer.flagged,
        },
        db,
      );
      latest.set(answer.questionId, savedAt);
      count++;
    }
    return count;
  }

  private inGrace(attempt: Attempt, now: Date): boolean {
    return now.getTime() <= attempt.deadlineAt.getTime() + SAVE_GRACE_SECONDS * 1000;
  }

  private submittedError(): AppError {
    return new AppError(409, 'ATTEMPT_CLOSED', 'Bài làm này đã được nộp.');
  }

  private closedError(): AppError {
    return new AppError(409, 'ATTEMPT_CLOSED', 'Bài làm đã kết thúc, không lưu thêm được.');
  }

  /** For G8 (US-34): every attempt of the session; the caller checks the teacher may watch. */
  ofSession(sessionId: string): Promise<MonitorAttemptRow[]> {
    return this.repository.ofSession(sessionId);
  }

  /** For G9 (US-50): every attempt of the session; the caller checks the teacher may see it. */
  reportOfSession(sessionId: string): Promise<ReportAttemptRow[]> {
    return this.repository.reportOfSession(sessionId);
  }

  /** For the report of a term (US-50); the caller has already checked the sessions. */
  figuresOfSessions(sessionIds: string[]): Promise<AttemptFigureRow[]> {
    return this.repository.figuresOfSessions(sessionIds);
  }

  /** Any attempt by id, for staff pages that check the session themselves; 404 when none. */
  async byId(attemptId: string): Promise<Attempt> {
    const attempt = await this.repository.findById(attemptId);
    if (!attempt) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài làm này.');
    return attempt;
  }

  /** The learner's own attempt; 404 when there is none, 403 when it is someone else's. */
  requireOwn(actor: Actor, attemptId: string): Promise<Attempt> {
    return this.owned(actor, attemptId);
  }

  private async owned(actor: Actor, attemptId: string): Promise<Attempt> {
    const attempt = await this.repository.findById(attemptId);
    if (!attempt) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài làm này.');
    if (attempt.learnerId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Đây không phải bài làm của bạn.');
    }
    return attempt;
  }

  /** Submitted, stopped, or past its deadline and the grace minute (section 8.5). */
  private refuseIfClosed(attempt: Attempt): void {
    if (attempt.status !== 'dang_lam' || !this.inGrace(attempt, this.clock.now())) {
      throw this.closedError();
    }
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

  private birthDateRequired(): AppError {
    return new AppError(
      409,
      'BIRTH_DATE_REQUIRED',
      'Hãy nhập ngày sinh ở trang Tài khoản trước khi vào thi.',
    );
  }

  private consentRequired(): AppError {
    return new AppError(
      409,
      'CONSENT_REQUIRED',
      'Bạn cần đồng ý với việc giám sát trước khi vào thi.',
    );
  }

  private blockedError(blocked: StartBlock): AppError {
    return new AppError(409, 'START_BLOCKED', START_BLOCK_MESSAGES[blocked], { reason: blocked });
  }
}
