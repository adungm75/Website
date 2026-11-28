import { z } from 'zod';
import { questionTypeSchema } from './question.schema';
import { REVIEW_MODES } from './sessions';

/** How much of a submitted attempt its learner sees now (section 8.6, US-30). */
export const REVIEW_LEVELS = ['khong', 'chi_diem', 'bai_lam', 'bai_lam_va_dap_an'] as const;
export type ReviewLevel = (typeof REVIEW_LEVELS)[number];

/** `GET /api/attempts/:id/result` */
export const attemptResultSchema = z.object({
  attemptId: z.string(),
  sessionId: z.string(),
  title: z.string(),
  classroomName: z.string(),
  status: z.enum(['da_nop', 'bi_dung']),
  submittedAt: z.iso.datetime(),
  /** The session's own setting. */
  review: z.enum(REVIEW_MODES),
  /** What is shown now. */
  level: z.enum(REVIEW_LEVELS),
  /** When more will be shown (the work, the right answers), if it ever will. */
  moreAt: z.iso.datetime().nullable(),
  /** From `chi_diem` up. */
  score: z.number().nullable(),
  maxScore: z.number().nullable(),
  /** `diem / diem_toi_da × 10`, two decimals (section 7.4). */
  scale10: z.number().nullable(),
  /** From `bai_lam` up, in the attempt's order. */
  questions: z
    .array(
      z.object({
        id: z.string(),
        type: questionTypeSchema,
        content: z.record(z.string(), z.unknown()),
        points: z.number(),
        /** Null until the whole session has ended, so nobody learns a right answer early. */
        score: z.number().nullable(),
        response: z.unknown().nullable(),
        /** Only at `bai_lam_va_dap_an`. */
        answerKey: z.record(z.string(), z.unknown()).nullable(),
      }),
    )
    .nullable(),
});
export type AttemptResult = z.infer<typeof attemptResultSchema>;

/** `GET /api/me/results`: the learner's submitted attempts, newest first. */
export const myResultSchema = z.object({
  attemptId: z.string(),
  title: z.string(),
  classroomName: z.string(),
  submittedAt: z.iso.datetime(),
  /** Null when the session does not show the score (yet). */
  score: z.number().nullable(),
  maxScore: z.number().nullable(),
});
export type MyResult = z.infer<typeof myResultSchema>;
