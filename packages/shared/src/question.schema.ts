import { z } from 'zod';
import {
  FillBlankRules,
  MatchingRules,
  MultipleChoiceRules,
  OrderingRules,
  SingleChoiceRules,
  type QuestionRules,
} from './question-rules';

/**
 * The one shape every question takes, whatever it came from: typed by a teacher, pasted, read
 * from Word or Excel, or produced by the AI assistant (section 7.1). The rules of section 7.2
 * are part of the schema, so every source is checked the same way.
 */

export const QUESTION_TYPES = ['mot_dap_an', 'nhieu_dap_an', 'keo_tha', 'noi_cap'] as const;
export const questionTypeSchema = z.enum(QUESTION_TYPES);
export type QuestionType = z.infer<typeof questionTypeSchema>;

export const DIFFICULTIES = ['de', 'trung_binh', 'kho'] as const;
export const difficultySchema = z.enum(DIFFICULTIES);
export type Difficulty = z.infer<typeof difficultySchema>;

export const optionSchema = z.object({
  id: z.string().trim().min(1, 'Mã lựa chọn không được trống.').max(50),
  text: z
    .string()
    .trim()
    .min(1, 'Lựa chọn không được trống.')
    .max(1000, 'Lựa chọn dài tối đa 1000 ký tự.'),
  /** Keeps its place when the choices are shuffled, like "Tất cả các đáp án trên". */
  locked: z.boolean().optional(),
});
export type Option = z.infer<typeof optionSchema>;

/** Choices, cards or match items: at least two, at most this many. */
export const MAX_OPTIONS = 20;
const optionList = (tooFew: string, tooMany: string) =>
  z.array(optionSchema).min(2, tooFew).max(MAX_OPTIONS, tooMany);

/** An id as an answer refers to it; spaces around it are dropped, as on the option itself. */
const answerId = z.string().trim();

/** What every kind of question has. */
const common = {
  stem: z
    .string()
    .trim()
    .min(1, 'Nội dung câu hỏi không được trống.')
    .max(5000, 'Nội dung câu hỏi dài tối đa 5000 ký tự.'),
  points: z
    .number()
    .positive('Điểm phải lớn hơn 0.')
    .max(1000, 'Điểm tối đa là 1000.')
    // Grading rounds to hundredths (section 7.4): a finer value would round away.
    .multipleOf(0.01, 'Điểm chỉ có tối đa 2 chữ số thập phân.'),
  chapter: z.string().trim().min(1).max(100, 'Tên chương dài tối đa 100 ký tự.').optional(),
  difficulty: difficultySchema.optional(),
};

/** Adds the rule issues of one kind of question to a parse. */
function withRules<Shape extends z.ZodRawShape>(
  shape: z.ZodObject<Shape>,
  rules: QuestionRules<z.output<z.ZodObject<Shape>>>,
) {
  return shape.superRefine((draft, ctx) => {
    for (const issue of rules.check(draft)) {
      ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
    }
  });
}

const singleChoiceShape = z.object({
  type: z.literal('mot_dap_an'),
  ...common,
  options: optionList('Cần ít nhất 2 lựa chọn.', `Tối đa ${MAX_OPTIONS} lựa chọn.`),
  correct: answerId.min(1, 'Cần đúng 1 đáp án đúng.'),
});
export type SingleChoiceDraft = z.infer<typeof singleChoiceShape>;

const multipleChoiceShape = z.object({
  type: z.literal('nhieu_dap_an'),
  ...common,
  options: optionList('Cần ít nhất 2 lựa chọn.', `Tối đa ${MAX_OPTIONS} lựa chọn.`),
  correct: z.array(answerId).min(1, 'Cần ít nhất 1 đáp án đúng.'),
  /** Section 7.4: points × max(0, (right − wrong) / all right) instead of all or nothing. */
  partialCredit: z.boolean().optional(),
});
export type MultipleChoiceDraft = z.infer<typeof multipleChoiceShape>;

const fillBlankShape = z.object({
  type: z.literal('keo_tha'),
  mode: z.literal('dien_cho_trong'),
  ...common,
  items: optionList('Cần ít nhất 2 thẻ.', `Tối đa ${MAX_OPTIONS} thẻ.`),
  /** Blank number (as in `[[1]]`) → id of the card that belongs there. */
  correct: z.record(answerId, answerId),
});
export type FillBlankDraft = z.infer<typeof fillBlankShape>;

const orderingShape = z.object({
  type: z.literal('keo_tha'),
  mode: z.literal('sap_xep'),
  ...common,
  items: optionList('Cần ít nhất 2 thẻ.', `Tối đa ${MAX_OPTIONS} thẻ.`),
  correctOrder: z.array(answerId),
});
export type OrderingDraft = z.infer<typeof orderingShape>;

const matchingShape = z.object({
  type: z.literal('noi_cap'),
  ...common,
  left: optionList('Cần ít nhất 2 cặp để nối.', `Tối đa ${MAX_OPTIONS} cặp.`),
  /** May hold more items than `left`, as distractors. */
  right: optionList('Cần ít nhất 2 mục ở cột phải.', `Tối đa ${MAX_OPTIONS} mục ở cột phải.`),
  /** Left id → right id. */
  correct: z.record(answerId, answerId),
});
export type MatchingDraft = z.infer<typeof matchingShape>;

export const questionDraftSchema = z.discriminatedUnion(
  'type',
  [
    withRules(singleChoiceShape, new SingleChoiceRules()),
    withRules(multipleChoiceShape, new MultipleChoiceRules()),
    z.discriminatedUnion(
      'mode',
      [
        withRules(fillBlankShape, new FillBlankRules()),
        withRules(orderingShape, new OrderingRules()),
      ],
      {
        error: 'Câu kéo thả cần kiểu dien_cho_trong (điền chỗ trống) hoặc sap_xep (sắp xếp).',
      },
    ),
    withRules(matchingShape, new MatchingRules()),
  ],
  { error: 'Loại câu phải là mot_dap_an, nhieu_dap_an, keo_tha hoặc noi_cap.' },
);
export type QuestionDraft = z.infer<typeof questionDraftSchema>;
export type QuestionDraftInput = z.input<typeof questionDraftSchema>;

/**
 * The form two stems are compared in to spot duplicates (section 7.2): Unicode NFC, lower case,
 * runs of white space as one space, no space at either end.
 */
export function normalizeStem(stem: string): string {
  return stem.normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/g, ' ').trim();
}
