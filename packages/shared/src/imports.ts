import { MAX_EXAM_QUESTIONS } from './exams';
import type { QuestionError } from './question-validator';
import type { ReadQuestion } from './text-question-reader';

/** A question file is a few hundred kilobytes at most; anything larger is refused. */
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
/** Questions read from one text or file at most: as many as one exam may hold. */
export const MAX_IMPORT_QUESTIONS = MAX_EXAM_QUESTIONS;
/** File types the import screen takes (section 8.11). */
export const IMPORT_FILE_EXTENSIONS = ['.docx', '.xlsx', '.csv'] as const;

/** Sheets of the Excel template; the questions are read from the first one. */
export const QUESTION_SHEET = 'Câu hỏi';
export const GUIDE_SHEET = 'Hướng dẫn';

/** Columns of the Excel template, in order (section 8.11). */
export const QUESTION_COLUMNS = [
  'loai',
  'noi_dung',
  'lua_chon',
  'dap_an',
  'diem',
  'chuong',
  'do_kho',
  'co_dinh',
] as const;
export type QuestionColumn = (typeof QUESTION_COLUMNS)[number];

/** The `loai` column: the four types, the drag-and-drop one in its two modes. */
export const SHEET_KINDS = [
  'mot_dap_an',
  'nhieu_dap_an',
  'keo_tha_dien',
  'keo_tha_sap_xep',
  'noi_cap',
] as const;
export type SheetKind = (typeof SHEET_KINDS)[number];

/** A file as it was read, before it becomes a draft. */
export interface ImportFileResult {
  source: 'word' | 'excel';
  /**
   * The original, one line per line of the Word text (read exactly as if it had been pasted)
   * or per row of the sheet (cells separated by tabs).
   */
  original: string;
  questions: ReadQuestion[];
  /** Each with the line of the text (Word) or the row of the sheet (Excel). */
  errors: QuestionError[];
}
