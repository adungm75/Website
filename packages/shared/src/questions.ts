import { z } from 'zod';
import {
  difficultySchema,
  questionDraftSchema,
  questionTypeSchema,
  type Difficulty,
  type Option,
  type QuestionDraft,
  type QuestionType,
} from './question.schema';

/** `CAU_HOI.nguon` */
export const QUESTION_SOURCES = ['soan_tay', 'nhap_file', 'ai'] as const;
export const questionSourceSchema = z.enum(QUESTION_SOURCES);
export type QuestionSource = z.infer<typeof questionSourceSchema>;

/** `CAU_HOI.noi_dung`: what is shown, never the answer. */
export type QuestionContent =
  | { stem: string; options: Option[] }
  | { mode: 'dien_cho_trong' | 'sap_xep'; stem: string; items: Option[] }
  | { stem: string; left: Option[]; right: Option[] };

/** `CAU_HOI.dap_an` */
export type AnswerKey =
  | { correct: string }
  | { correct: string[]; partialCredit?: boolean }
  | { correct: Record<string, string> }
  | { correctOrder: string[] };

/** A question as CAU_HOI stores it: the display and the answer in two JSON columns. */
export interface StoredQuestion {
  type: QuestionType;
  content: QuestionContent;
  answerKey: AnswerKey;
  defaultPoints: number;
  chapter?: string;
  difficulty?: Difficulty;
}

const meta = (draft: QuestionDraft) => ({
  defaultPoints: draft.points,
  ...(draft.chapter !== undefined && { chapter: draft.chapter }),
  ...(draft.difficulty !== undefined && { difficulty: draft.difficulty }),
});

/** Splits a question into the shown part and the answer (section 7.1). */
export function splitQuestion(draft: QuestionDraft): StoredQuestion {
  switch (draft.type) {
    case 'mot_dap_an':
      return {
        type: draft.type,
        content: { stem: draft.stem, options: draft.options },
        answerKey: { correct: draft.correct },
        ...meta(draft),
      };
    case 'nhieu_dap_an':
      return {
        type: draft.type,
        content: { stem: draft.stem, options: draft.options },
        answerKey: {
          correct: draft.correct,
          ...(draft.partialCredit !== undefined && { partialCredit: draft.partialCredit }),
        },
        ...meta(draft),
      };
    case 'keo_tha':
      return {
        type: draft.type,
        content: { mode: draft.mode, stem: draft.stem, items: draft.items },
        answerKey:
          draft.mode === 'sap_xep'
            ? { correctOrder: draft.correctOrder }
            : { correct: draft.correct },
        ...meta(draft),
      };
    case 'noi_cap':
      return {
        type: draft.type,
        content: { stem: draft.stem, left: draft.left, right: draft.right },
        answerKey: { correct: draft.correct },
        ...meta(draft),
      };
  }
}

/** The inverse of `splitQuestion`, checked against the common schema. */
export function joinQuestion(stored: StoredQuestion): QuestionDraft {
  return questionDraftSchema.parse({
    type: stored.type,
    ...stored.content,
    ...stored.answerKey,
    points: stored.defaultPoints,
    ...(stored.chapter != null && { chapter: stored.chapter }),
    ...(stored.difficulty != null && { difficulty: stored.difficulty }),
  });
}

/** What a learner receives about a question: the shown part only (US-17 criterion 5). */
export interface LearnerQuestion {
  id: string;
  type: QuestionType;
  content: QuestionContent;
}

export function learnerView(
  question: { id: string } & Pick<StoredQuestion, 'type' | 'content'>,
): LearnerQuestion {
  return { id: question.id, type: question.type, content: question.content };
}

// ---- API contracts ----------------------------------------------------------

/** `GET /api/questions` */
export const questionQuerySchema = z.object({
  subjectId: z.string().min(1, 'Vui lòng chọn môn học.'),
  chapter: z.string().trim().max(100).optional(),
  difficulty: difficultySchema.optional(),
  type: questionTypeSchema.optional(),
  source: questionSourceSchema.optional(),
  /** Matches the stem. */
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type QuestionQuery = z.input<typeof questionQuerySchema>;

/** One question of the bank as a teacher sees it, answer included. */
export const bankQuestionSchema = z.object({
  id: z.string(),
  subjectId: z.string(),
  source: questionSourceSchema,
  createdBy: z.object({ id: z.string(), name: z.string() }),
  createdAt: z.iso.datetime(),
  /** False when another teacher wrote it, or once an exam uses it. */
  canEdit: z.boolean(),
  /** Exams that use the question; such a question can no longer be changed. */
  examCount: z.number().int(),
  draft: questionDraftSchema,
});
export type BankQuestion = z.infer<typeof bankQuestionSchema>;

export const bankQuestionListSchema = z.object({
  items: z.array(bankQuestionSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  /** Every chapter of the subject, for the filter. */
  chapters: z.array(z.string()),
});
export type BankQuestionList = z.infer<typeof bankQuestionListSchema>;

/** `POST /api/questions`: `force` adds a question even though the bank has the same stem. */
export const createQuestionSchema = z.object({
  subjectId: z.string().min(1, 'Vui lòng chọn môn học.'),
  draft: questionDraftSchema,
  force: z.boolean().optional(),
});
export type CreateQuestionInput = z.input<typeof createQuestionSchema>;

/** `PATCH /api/questions/:id`: the whole question is sent again. */
export const updateQuestionSchema = createQuestionSchema.omit({ subjectId: true });
export type UpdateQuestionInput = z.input<typeof updateQuestionSchema>;

/** `details` of the 409 `DUPLICATE_QUESTION` answer. */
export const duplicateQuestionSchema = z.object({
  duplicateOf: z.object({ id: z.string(), stem: z.string() }),
});
export type DuplicateQuestion = z.infer<typeof duplicateQuestionSchema>;
