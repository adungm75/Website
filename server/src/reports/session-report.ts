import {
  scale10Of,
  type AttemptStatus,
  type QuestionStat,
  type QuestionType,
  type ResultRow,
  type ScoreSummary,
  type SubmitMethod,
  type ViolationReport,
  type ViolationType,
} from '@app/shared';

export interface ReportLearner {
  id: string;
  name: string;
  code: string | null;
}

export interface ReportQuestion {
  id: string;
  type: QuestionType;
  stem: string;
  points: number;
}

/** An attempt of the session with what the report needs of its answers and violations. */
export interface ReportAttempt {
  id: string;
  learner: ReportLearner;
  attemptNo: number;
  status: AttemptStatus;
  score: number | null;
  maxScore: number | null;
  submittedAt: Date | null;
  submitMethod: SubmitMethod | null;
  violationCount: number;
  answers: { questionId: string; score: number | null }[];
  violations: { type: string; counted: boolean; handling: 'chua' | 'da_go' }[];
}

export interface SessionReport {
  summary: ScoreSummary;
  rows: ResultRow[];
  questions: QuestionStat[];
  violations: ViolationReport;
}

/** Points are stored with two decimals; this absorbs the rounding of a sum. */
const EPSILON = 1e-6;

const isSubmitted = (attempt: { status: AttemptStatus }) => attempt.status !== 'dang_lam';

/** G9 (US-50): the score table, how each question went and the violations of one session. */
export class SessionReportBuilder {
  build(input: {
    /** The class as it is now, in the order to list. */
    members: ReportLearner[];
    /** In the exam's order. */
    questions: ReportQuestion[];
    attempts: ReportAttempt[];
  }): SessionReport {
    const latest = this.latestByLearner(input.attempts);
    // Someone removed from the class keeps their row: their work is still there.
    const learners = [...input.members];
    const listed = new Set(learners.map((member) => member.id));
    for (const attempt of latest.values()) {
      if (!listed.has(attempt.learner.id)) learners.push(attempt.learner);
    }
    const rows = learners.map((learner) => this.rowOf(learner, latest.get(learner.id)));
    const submitted = [...latest.values()].filter(isSubmitted);
    return {
      // Over every row, those who left the class included, so "submitted" never exceeds it.
      summary: this.summarize(rows, rows.length),
      rows,
      questions: this.questionStats(input.questions, submitted),
      violations: this.violationReport(input.attempts),
    };
  }

  /** Average, highest and lowest of the submitted rows, on the scale of 10. */
  summarize(rows: Pick<ResultRow, 'status' | 'scale10'>[], members: number): ScoreSummary {
    const scores = rows
      .filter((row) => row.status === 'da_nop' || row.status === 'bi_dung')
      .map((row) => row.scale10)
      .filter((value): value is number => value !== null);
    return {
      members,
      submitted: scores.length,
      average10: scores.length
        ? Math.round((scores.reduce((sum, value) => sum + value, 0) / scores.length) * 100) / 100
        : null,
      highest10: scores.length ? Math.max(...scores) : null,
      lowest10: scores.length ? Math.min(...scores) : null,
    };
  }

  private latestByLearner(attempts: ReportAttempt[]): Map<string, ReportAttempt> {
    const latest = new Map<string, ReportAttempt>();
    for (const attempt of attempts) {
      const before = latest.get(attempt.learner.id);
      if (!before || attempt.attemptNo > before.attemptNo) latest.set(attempt.learner.id, attempt);
    }
    return latest;
  }

  private rowOf(learner: ReportLearner, attempt: ReportAttempt | undefined): ResultRow {
    return {
      learner,
      attemptId: attempt?.id ?? null,
      attemptNo: attempt?.attemptNo ?? null,
      status: attempt?.status ?? 'chua_lam',
      score: attempt?.score ?? null,
      maxScore: attempt?.maxScore ?? null,
      scale10: attempt ? scale10Of(attempt.score, attempt.maxScore) : null,
      submittedAt: attempt?.submittedAt?.toISOString() ?? null,
      submitMethod: attempt?.submitMethod ?? null,
      violationCount: attempt?.violationCount ?? 0,
    };
  }

  /** An unanswered question counts as wrong: the rate is over every submitted attempt. */
  private questionStats(questions: ReportQuestion[], submitted: ReportAttempt[]): QuestionStat[] {
    return questions.map((question, index) => {
      let answered = 0;
      let correct = 0;
      for (const attempt of submitted) {
        const answer = attempt.answers.find((item) => item.questionId === question.id);
        if (!answer) continue;
        answered += 1;
        if (answer.score !== null && answer.score >= question.points - EPSILON) correct += 1;
      }
      return {
        questionId: question.id,
        position: index + 1,
        type: question.type,
        stem: question.stem,
        points: question.points,
        answered,
        correct,
        correctRate: submitted.length ? correct / submitted.length : null,
      };
    });
  }

  /** Over every attempt of the session; recorded-only events are left out. */
  private violationReport(attempts: ReportAttempt[]): ViolationReport {
    const byType = new Map<string, number>();
    let counted = 0;
    let dismissed = 0;
    for (const violation of attempts.flatMap((attempt) => attempt.violations)) {
      if (!violation.counted) continue;
      if (violation.handling === 'da_go') {
        dismissed += 1;
        continue;
      }
      counted += 1;
      byType.set(violation.type, (byType.get(violation.type) ?? 0) + 1);
    }
    return {
      counted,
      dismissed,
      stopped: attempts.filter((attempt) => attempt.status === 'bi_dung').length,
      byType: [...byType]
        .map(([type, count]) => ({ type: type as ViolationType, count }))
        .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type)),
    };
  }
}
