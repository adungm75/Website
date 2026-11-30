import { z } from 'zod';
import type { DraftDetail } from './drafts';
import { SHEET_KINDS } from './imports';
import { DIFFICULTIES, difficultySchema } from './question.schema';

/**
 * What the AI assistant must answer when it writes questions (section 8.12). The shape is flat,
 * every field required and no other field allowed, so that it can be sent as a strict JSON
 * schema (`response_format: json_schema, strict: true`). The server turns each item into the
 * common `QuestionDraft` and checks it with the same rules as any other source.
 *
 * - `mot_dap_an`, `nhieu_dap_an`: `options` are the choices, `correct` the ids of the right ones.
 * - `keo_tha_dien`: the stem marks blanks `[[1]]`, `[[2]]`…; `options` are the cards;
 *   `correct[i]` is the id of the card of blank i + 1.
 * - `keo_tha_sap_xep`: `options` are the cards in their right order; `correct` is empty.
 * - `noi_cap`: `options` are the left items, `right` the right items; `correct[i]` is the id of
 *   the right item matched with left item i.
 */
export const aiQuestionSchema = z
  .object({
    kind: z.enum(SHEET_KINDS),
    stem: z.string(),
    options: z.array(z.object({ id: z.string(), text: z.string(), locked: z.boolean() }).strict()),
    right: z.array(z.object({ id: z.string(), text: z.string() }).strict()),
    correct: z.array(z.string()),
    points: z.number(),
    difficulty: z.enum(DIFFICULTIES),
    chapter: z.string(),
  })
  .strict();
export type AiQuestion = z.infer<typeof aiQuestionSchema>;

export const aiQuestionSetSchema = z.object({ questions: z.array(aiQuestionSchema) }).strict();
export type AiQuestionSet = z.infer<typeof aiQuestionSetSchema>;

/** Questions one request may ask for. */
export const MAX_AI_QUESTIONS = 30;
/** Text of a document pasted as material for the questions. */
export const MAX_AI_MATERIAL_LENGTH = 20_000;

/** `POST /api/ai/generate`: a set of questions on a topic, or from a pasted document. */
export const generateQuestionsSchema = z.object({
  subjectId: z.string().min(1, 'Vui lòng chọn môn học.'),
  topic: z.string().trim().min(1, 'Vui lòng nhập chủ đề.').max(500, 'Chủ đề dài tối đa 500 ký tự.'),
  count: z
    .number({ error: 'Số câu phải là một số.' })
    .int('Số câu phải là số nguyên.')
    .min(1, 'Cần ít nhất 1 câu.')
    .max(MAX_AI_QUESTIONS, `Mỗi lần soạn tối đa ${MAX_AI_QUESTIONS} câu.`),
  kinds: z.array(z.enum(SHEET_KINDS)).min(1, 'Chọn ít nhất một loại câu.'),
  difficulty: difficultySchema.optional(),
  material: z
    .string()
    .max(MAX_AI_MATERIAL_LENGTH, `Tài liệu dài tối đa ${MAX_AI_MATERIAL_LENGTH} ký tự.`)
    .optional(),
  /** The conversation of G5 the request belongs to; a new one is started without it. */
  sessionId: z.string().min(1).optional(),
});
export type GenerateQuestionsInput = z.input<typeof generateQuestionsSchema>;

/** `GET /api/ai/usage`: "Đã dùng x/50 lượt hôm nay". */
export interface AiUsage {
  used: number;
  limit: number;
  /** Whether a real provider is configured; `mock` answers with fixed examples. */
  provider: 'mock' | 'groq' | 'openrouter' | 'ollama';
}

/** `POST /api/ai/generate` */
export interface GeneratedDraft {
  sessionId: string;
  draft: DraftDetail;
  usage: AiUsage;
}
