import type { AttemptResult, MyResult, ReviewLevel, SessionConfig } from '@app/shared';
import type { SessionUser } from '../common/authz';
import type { Clock } from '../common/clock';
import { AppError } from '../common/errors';
import type { ExamsService } from '../exams/exams.service';
import type { LearnerSessionAccess, SessionsService } from '../exams/sessions.service';
import type { AttemptRow, AttemptsRepository } from './attempts.repository';
import type { Permutation, PermutationBuilder } from './permutation';

type Actor = Pick<SessionUser, 'id' | 'role'>;

const HOUR = 3_600_000;

/** What is shown now, and when more will be (section 8.6; decisions of 27/11/2026). */
export interface Visibility {
  level: ReviewLevel;
  moreAt: Date | null;
}

/**
 * The review rules of one session. Without K the session's mode applies, except that right
 * answers wait for the end of the session. With K the score is all there is (or nothing, for
 * `khong`) until end + K; from then on the work and the right answers.
 */
export function visibilityOf(
  config: Pick<SessionConfig, 'review' | 'reviewAfter'>,
  session: { endsAt: Date; ended: boolean },
  now: Date,
): Visibility {
  if (config.reviewAfter) {
    const unit = config.reviewAfter.unit === 'gio' ? HOUR : 24 * HOUR;
    const opensAt = new Date(session.endsAt.getTime() + config.reviewAfter.amount * unit);
    if (now >= opensAt) return { level: 'bai_lam_va_dap_an', moreAt: null };
    return { level: config.review === 'khong' ? 'khong' : 'chi_diem', moreAt: opensAt };
  }
  if (config.review === 'bai_lam_va_dap_an' && !session.ended) {
    return { level: 'bai_lam', moreAt: session.endsAt };
  }
  return { level: config.review, moreAt: null };
}

const showsScore = (level: ReviewLevel) => level !== 'khong';
const showsWork = (level: ReviewLevel) => level === 'bai_lam' || level === 'bai_lam_va_dap_an';

/** H5 (US-30): a learner's own results, as much as the session lets them see now. */
export class ResultsService {
  constructor(
    private readonly repository: AttemptsRepository,
    private readonly sessions: SessionsService,
    private readonly exams: ExamsService,
    private readonly permutations: PermutationBuilder,
    private readonly clock: Clock,
  ) {}

  async result(actor: Actor, attemptId: string): Promise<AttemptResult> {
    const attempt = await this.repository.findById(attemptId);
    if (!attempt) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài làm này.');
    if (attempt.learnerId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Đây không phải bài làm của bạn.');
    }
    if (attempt.status === 'dang_lam') {
      throw new AppError(409, 'ATTEMPT_IN_PROGRESS', 'Bài làm này chưa được nộp.');
    }
    const session = await this.sessions.ofAttempt(attempt.examSessionId);
    const { level, moreAt } = this.visibility(session);
    const ended = ResultsService.hasEnded(session);
    return {
      attemptId: attempt.id,
      sessionId: session.id,
      title: session.title,
      classroomName: session.classroomName,
      status: attempt.status,
      submittedAt: attempt.submittedAt!.toISOString(),
      review: session.config.review,
      level,
      moreAt: moreAt?.toISOString() ?? null,
      score: showsScore(level) ? attempt.score : null,
      maxScore: showsScore(level) ? attempt.maxScore : null,
      scale10: showsScore(level) ? ResultsService.scale10(attempt) : null,
      questions: showsWork(level) ? await this.work(attempt, session, level, ended) : null,
    };
  }

  /** `GET /api/me/results`: submitted attempts, newest first, the score where it may be seen. */
  async mine(actor: Actor): Promise<MyResult[]> {
    const attempts = await this.repository.submittedOf(actor.id);
    const results: MyResult[] = [];
    for (const attempt of attempts) {
      const session = await this.sessions.ofAttempt(attempt.examSessionId);
      const shown = showsScore(this.visibility(session).level);
      results.push({
        attemptId: attempt.id,
        title: session.title,
        classroomName: session.classroomName,
        submittedAt: attempt.submittedAt!.toISOString(),
        score: shown ? attempt.score : null,
        maxScore: shown ? attempt.maxScore : null,
      });
    }
    return results;
  }

  private visibility(session: LearnerSessionAccess): Visibility {
    return visibilityOf(
      session.config,
      { endsAt: session.endsAt, ended: ResultsService.hasEnded(session) },
      this.clock.now(),
    );
  }

  private static hasEnded(session: LearnerSessionAccess): boolean {
    return session.state === 'da_ket_thuc' || session.state === 'da_huy';
  }

  /**
   * The attempt's questions in its own order, with the learner's answers. The score of each
   * question is shown only once the whole session has ended (decision of 29/11/2026): an early
   * submitter would otherwise learn which answers were right while others still work.
   */
  private async work(
    attempt: AttemptRow,
    session: LearnerSessionAccess,
    level: ReviewLevel,
    ended: boolean,
  ) {
    const content = await this.exams.contentForAttempt(session.examId);
    const byId = new Map(content.map((item) => [item.question.id, item]));
    const answers = new Map(attempt.answers.map((answer) => [answer.questionId, answer]));
    const shown = this.permutations.arrange(
      content.map(({ question }) => ({
        id: question.id,
        type: question.type,
        content: question.content,
      })),
      attempt.permutation as unknown as Permutation,
    );
    return shown.map((question) => {
      const item = byId.get(question.id)!;
      const answer = answers.get(question.id);
      return {
        id: question.id,
        type: question.type,
        content: question.content as Record<string, unknown>,
        points: item.points,
        score: ended ? (answer?.score ?? 0) : null,
        response: answer?.response ?? null,
        answerKey:
          level === 'bai_lam_va_dap_an'
            ? (item.question.answerKey as Record<string, unknown>)
            : null,
      };
    });
  }

  /** `diem / diem_toi_da × 10`, rounded to two decimals (section 7.4). */
  private static scale10(attempt: AttemptRow): number | null {
    if (attempt.score === null || !attempt.maxScore) return null;
    return Math.round((attempt.score / attempt.maxScore) * 1000) / 100;
  }
}
