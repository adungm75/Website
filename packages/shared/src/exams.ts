import { z } from 'zod';
import { difficultySchema, questionTypeSchema } from './question.schema';
import { bankQuestionSchema } from './questions';

/** `DE_THI.trang_thai` */
export const EXAM_STATUSES = ['nhap', 'san_sang'] as const;
export const examStatusSchema = z.enum(EXAM_STATUSES);
export type ExamStatus = z.infer<typeof examStatusSchema>;

/** Questions one exam may hold. */
export const MAX_EXAM_QUESTIONS = 200;

/** What a question is worth in an exam: the same bounds as a question's own points. */
export const examPointsSchema = z
  .number({ error: 'Điểm phải là một số.' })
  .positive('Điểm phải lớn hơn 0.')
  .max(1000, 'Điểm tối đa là 1000.')
  .multipleOf(0.01, 'Điểm chỉ có tối đa 2 chữ số thập phân.');

const title = z
  .string()
  .trim()
  .min(1, 'Vui lòng nhập tên đề.')
  .max(200, 'Tên đề dài tối đa 200 ký tự.');
const description = z.string().trim().max(2000, 'Mô tả dài tối đa 2000 ký tự.');

/** `POST /api/exams` */
export const createExamSchema = z.object({
  subjectId: z.string().min(1, 'Vui lòng chọn môn học.'),
  title,
  description: description.optional(),
});
export type CreateExamInput = z.input<typeof createExamSchema>;

/**
 * One question of an exam as it is saved: its order is its place in the list. Without
 * `points` it is worth the question's own default (`diem_mac_dinh`).
 */
export const examItemSchema = z.object({
  questionId: z.string().min(1),
  points: examPointsSchema.optional(),
});
export type ExamItem = z.infer<typeof examItemSchema>;

/** `PATCH /api/exams/:id`: `items`, when sent, is the whole list of questions in order. */
export const updateExamSchema = z.object({
  title: title.optional(),
  description: description.optional(),
  status: examStatusSchema.optional(),
  items: z
    .array(examItemSchema)
    .max(MAX_EXAM_QUESTIONS, `Một đề có tối đa ${MAX_EXAM_QUESTIONS} câu.`)
    .superRefine((items, ctx) => {
      const seen = new Set<string>();
      items.forEach((item, index) => {
        if (seen.has(item.questionId)) {
          ctx.addIssue({
            code: 'custom',
            path: [index, 'questionId'],
            message: `Câu thứ ${index + 1} đã có trong đề.`,
          });
        }
        seen.add(item.questionId);
      });
    })
    .optional(),
});
export type UpdateExamInput = z.input<typeof updateExamSchema>;

/** `POST /api/exams/:id/random-pick`: questions to add, not yet saved into the exam. */
export const randomPickSchema = z.object({
  count: z
    .number({ error: 'Số câu phải là một số.' })
    .int('Số câu phải là số nguyên.')
    .min(1, 'Cần rút ít nhất 1 câu.')
    .max(MAX_EXAM_QUESTIONS, `Rút tối đa ${MAX_EXAM_QUESTIONS} câu.`),
  chapter: z.string().trim().max(100).optional(),
  difficulty: difficultySchema.optional(),
  type: questionTypeSchema.optional(),
  /** Questions the exam already holds (saved or not), which must not be drawn again. */
  exclude: z.array(z.string()).max(MAX_EXAM_QUESTIONS).default([]),
});
export type RandomPickInput = z.input<typeof randomPickSchema>;

export const randomPickResultSchema = z.object({ questions: z.array(bankQuestionSchema) });
export type RandomPickResult = z.infer<typeof randomPickResultSchema>;

/** `details` of the 409 `NOT_ENOUGH_QUESTIONS` answer. */
export const notEnoughQuestionsSchema = z.object({
  wanted: z.number().int(),
  available: z.number().int(),
  missing: z.number().int(),
});
export type NotEnoughQuestions = z.infer<typeof notEnoughQuestionsSchema>;

/** One exam in the list. */
export const examSummarySchema = z.object({
  /** Has exam sessions: only an administrator may delete it. */
  used: z.boolean().optional(),
  id: z.string(),
  subject: z.object({ id: z.string(), code: z.string(), name: z.string() }),
  title: z.string(),
  status: examStatusSchema,
  questionCount: z.number().int(),
  totalPoints: z.number(),
  createdBy: z.object({ id: z.string(), name: z.string() }),
  createdAt: z.iso.datetime(),
  /** A session of the exam has opened: its questions can no longer change (section 8.3). */
  locked: z.boolean(),
});
export type ExamSummary = z.infer<typeof examSummarySchema>;

/** `GET /api/exams/:id`: the exam with its questions in order, answers included. */
export const examDetailSchema = examSummarySchema.extend({
  description: z.string().nullable(),
  items: z.array(
    z.object({
      points: z.number(),
      /** False once the question has left the bank; the exam keeps it all the same. */
      inBank: z.boolean(),
      question: bankQuestionSchema,
    }),
  ),
});
export type ExamDetail = z.infer<typeof examDetailSchema>;

/** `GET /api/exams` */
export const examQuerySchema = z.object({
  subjectId: z.string().optional(),
});
