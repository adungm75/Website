import { z } from 'zod';
import type { AttemptStatus } from './attempts';
import type { QuestionType } from './question.schema';
import type { SessionState } from './session-schedule';
import type { ViolationType } from './sessions';

/** `BAI_THI.cach_nop` */
export const SUBMIT_METHODS = ['nguoi_hoc', 'het_gio', 'may_chu', 'dung_bai'] as const;
export type SubmitMethod = (typeof SUBMIT_METHODS)[number];

export const SUBMIT_METHOD_LABELS: Record<SubmitMethod, string> = {
  nguoi_hoc: 'Người học nộp',
  het_gio: 'Hết giờ',
  may_chu: 'Máy chủ nộp',
  dung_bai: 'Dừng bài',
};

/** A row of the score table: a member of the class and their latest attempt, if any. */
export type ResultStatus = AttemptStatus | 'chua_lam';

export const RESULT_STATUS_LABELS: Record<ResultStatus, string> = {
  chua_lam: 'Chưa làm',
  dang_lam: 'Đang làm',
  da_nop: 'Đã nộp',
  bi_dung: 'Bị dừng',
};

export interface ResultRow {
  learner: { id: string; name: string; code: string | null };
  attemptId: string | null;
  attemptNo: number | null;
  status: ResultStatus;
  score: number | null;
  maxScore: number | null;
  /** `diem / diem_toi_da × 10`, two decimals (section 7.4). */
  scale10: number | null;
  submittedAt: string | null;
  submitMethod: SubmitMethod | null;
  /** The server's count of counted violations, dismissals taken off. */
  violationCount: number;
}

/** How one question went, over the submitted attempts. */
export interface QuestionStat {
  questionId: string;
  /** 1-based, in the exam's own order. */
  position: number;
  type: QuestionType;
  stem: string;
  points: number;
  /** Submitted attempts with an answer to it. */
  answered: number;
  /** Submitted attempts with the full points. */
  correct: number;
  /** `correct / submitted`, from 0 to 1; null when nobody has submitted. */
  correctRate: number | null;
}

export interface ViolationReport {
  /** Counted violations still standing. */
  counted: number;
  /** Counted violations the teacher took off. */
  dismissed: number;
  /** Attempts the fourth violation stopped. */
  stopped: number;
  byType: { type: ViolationType; count: number }[];
}

export interface ScoreSummary {
  members: number;
  submitted: number;
  /** On the scale of 10, two decimals; null without a submitted attempt. */
  average10: number | null;
  highest10: number | null;
  lowest10: number | null;
}

/** `GET /api/sessions/:id/results` (G9). */
export interface SessionResults {
  session: {
    id: string;
    title: string;
    classroomName: string;
    examTitle: string;
    openAt: string;
    closeAt: string;
    state: SessionState;
  };
  summary: ScoreSummary;
  rows: ResultRow[];
  questions: QuestionStat[];
  violations: ViolationReport;
}

/** One session of `GET /api/reports`. */
export interface ReportSession {
  id: string;
  title: string;
  classroom: { id: string; name: string };
  openAt: string;
  state: SessionState;
  summary: ScoreSummary;
  /** Counted violations still standing. */
  violations: number;
}

/** `GET /api/reports?termId=&classId=` (G9 Báo cáo): the term, or one class of it. */
export interface TermReport {
  sessions: ReportSession[];
  /** Over every submitted attempt in scope. */
  summary: Omit<ScoreSummary, 'members'> & { sessions: number; violations: number };
}

/** `GET /api/reports` */
export const reportQuerySchema = z.object({
  termId: z.string().min(1, 'Vui lòng chọn kì học.'),
  classId: z.string().min(1).optional(),
});

/** On the scale of 10, two decimals (section 7.4). */
export function scale10Of(score: number | null, maxScore: number | null): number | null {
  if (score === null || !maxScore) return null;
  return Math.round((score / maxScore) * 1000) / 100;
}
