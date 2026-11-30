import { z } from 'zod';

import { MAX_IMPORT_QUESTIONS } from './imports';
import type { DuplicateWarning, QuestionError } from './question-validator';
import type { ReadQuestion } from './text-question-reader';

/** `BAN_NHAP.nguon` */
export const DRAFT_SOURCES = ['dan', 'word', 'excel', 'ai'] as const;
export type DraftSource = (typeof DRAFT_SOURCES)[number];

/** `BAN_NHAP.trang_thai` */
export const DRAFT_STATUSES = ['nhap', 'da_tao_de', 'huy'] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

/** A pasted text is a few hundred questions at most. */
export const MAX_IMPORT_TEXT_LENGTH = 300_000;

/** `POST /api/imports/text` */
export const importTextSchema = z.object({
  subjectId: z.string().min(1, 'Vui lòng chọn môn học.'),
  text: z
    .string()
    .max(MAX_IMPORT_TEXT_LENGTH, 'Nội dung quá dài: hãy chia thành nhiều lần nhập.')
    .refine((text) => text.trim() !== '', 'Vui lòng dán nội dung đề.'),
});
export type ImportTextInput = z.input<typeof importTextSchema>;

const origin = z.number().int().positive().optional();

/** `PATCH /api/drafts/:id`: the whole list of questions as the teacher left it. */
export const updateDraftSchema = z.object({
  questions: z
    .array(
      z.object({
        line: origin,
        row: origin,
        // Checked by the common rules, which report each mistake on its question.
        draft: z.record(z.string(), z.unknown()),
      }),
    )
    .max(MAX_IMPORT_QUESTIONS, `Một bản nháp có tối đa ${MAX_IMPORT_QUESTIONS} câu.`),
});
export type UpdateDraftInput = z.input<typeof updateDraftSchema>;

/** `POST /api/drafts/:id/create-exam` */
export const createExamFromDraftSchema = z.object({
  title: z.string().trim().min(1, 'Vui lòng nhập tên đề.').max(200, 'Tên đề dài tối đa 200 ký tự.'),
});
export type CreateExamFromDraftInput = z.input<typeof createExamFromDraftSchema>;

/** A draft as G4 shows it: the original text, the questions read from it and their errors. */
export interface DraftDetail {
  id: string;
  subject: { id: string; code: string; name: string };
  source: DraftSource;
  status: DraftStatus;
  /**
   * The original, one line per line of text (pasted, Word) or per row of the sheet (Excel),
   * so that a question's `line` or `row` points into it. Null for a draft of the AI assistant.
   */
  original: string | null;
  questions: ReadQuestion[];
  errors: QuestionError[];
  /** Questions whose stem is already in the bank of the subject or earlier in the draft. */
  duplicates: DuplicateWarning[];
  examId: string | null;
  createdAt: string;
}

/** `GET /api/drafts`: the teacher's drafts still waiting for "Tạo đề". */
export interface DraftSummary {
  id: string;
  subject: { id: string; code: string; name: string };
  source: DraftSource;
  questionCount: number;
  errorCount: number;
  createdAt: string;
}

/** `POST /api/drafts/:id/create-exam` */
export interface CreatedExam {
  examId: string;
  questionCount: number;
}
