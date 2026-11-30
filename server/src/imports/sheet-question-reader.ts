import {
  MAX_IMPORT_QUESTIONS,
  QUESTION_COLUMNS,
  QuestionValidator,
  SHEET_KINDS,
  type Difficulty,
  type Option,
  type QuestionColumn,
  type QuestionDraftInput,
  type QuestionError,
  type QuestionReader,
  type ReadQuestion,
  type ReadResult,
  type SheetKind,
} from '@app/shared';
import { AppError } from '../common/errors';
import type { Cell } from '../common/workbook';

/**
 * Reads the questions of the Excel template (section 8.11), one per row:
 * `loai | noi_dung | lua_chon | dap_an | diem | chuong | do_kho | co_dinh`.
 * Errors name the question and the row as Excel numbers it.
 */

const REQUIRED: readonly QuestionColumn[] = ['loai', 'noi_dung', 'lua_chon'];

const DIFFICULTY_WORDS: Record<string, Difficulty> = {
  de: 'de',
  trung_binh: 'trung_binh',
  kho: 'kho',
};

/** "Nội dung" → "noi_dung"; "Độ khó" → "do_kho". */
function key(cell: Cell): string {
  return String(cell ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '_');
}

const text = (cell: Cell) => (cell === null || cell === undefined ? '' : String(cell).trim());
const letter = (index: number) => String.fromCharCode(97 + index);

/** What one row is being turned into, with the errors found on the way. */
interface Row {
  question: number;
  row: number;
  errors: QuestionError[];
}

export class SheetQuestionReader implements QuestionReader<Cell[][]> {
  constructor(private readonly validator = new QuestionValidator()) {}

  read(sheet: Cell[][]): ReadResult {
    const headerIndex = sheet.findIndex((cells) => cells.some((cell) => text(cell) !== ''));
    const columns = this.columns(sheet[headerIndex] ?? []);
    const questions: ReadQuestion[] = [];
    const errors: QuestionError[] = [];

    for (let index = headerIndex + 1; index < sheet.length; index++) {
      const cells = sheet[index] ?? [];
      if (cells.every((cell) => text(cell) === '')) continue;
      if (questions.length === MAX_IMPORT_QUESTIONS) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `Mỗi lần nhập tối đa ${MAX_IMPORT_QUESTIONS} câu. Hãy chia file thành nhiều phần.`,
        );
      }
      const at = (column: QuestionColumn) => {
        const position = columns.get(column);
        return position === undefined ? '' : text(cells[position]);
      };
      const row: Row = { question: questions.length + 1, row: index + 1, errors: [] };
      const draft = this.toDraft(row, at);
      questions.push({ row: row.row, draft });
      errors.push(...row.errors, ...this.ruleErrors(row, draft));
    }
    return { questions, errors };
  }

  /** Column name → position, from the header row; refuses a sheet missing a needed column. */
  private columns(header: Cell[]): Map<QuestionColumn, number> {
    const known = new Set<string>(QUESTION_COLUMNS);
    const columns = new Map<QuestionColumn, number>();
    header.forEach((cell, position) => {
      const name = key(cell);
      if (known.has(name) && !columns.has(name as QuestionColumn)) {
        columns.set(name as QuestionColumn, position);
      }
    });
    const missing = REQUIRED.filter((column) => !columns.has(column));
    if (missing.length > 0) {
      // A CSV saved with ";" (Excel on a Vietnamese system) reads as one column.
      const semicolons = header.length === 1 && text(header[0]).includes(';');
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        semicolons
          ? 'File CSV phải ngăn cột bằng dấu phẩy. Trong Excel hãy lưu dạng "CSV UTF-8", hoặc dùng file .xlsx.'
          : `Hàng tiêu đề thiếu cột ${missing.join(', ')}. Hãy dùng file mẫu.`,
      );
    }
    return columns;
  }

  private toDraft(row: Row, at: (column: QuestionColumn) => string): QuestionDraftInput {
    const kind = at('loai') === '' ? '' : key(at('loai'));
    const choices = at('lua_chon')
      .split('|')
      .map((part) => part.trim())
      .filter(Boolean);
    const locked = new Set(this.letters(at('co_dinh')));
    const strange = [...locked].filter(
      (id) => !/^[a-z]$/.test(id) || id.charCodeAt(0) - 97 >= choices.length,
    );
    if (strange.length > 0) {
      this.fail(
        row,
        'options',
        `Cột co_dinh ghi "${at('co_dinh')}" nhưng không có lựa chọn tương ứng.`,
      );
    }
    const options: Option[] = choices.map((choice, index) => ({
      id: letter(index),
      text: choice,
      ...(locked.has(letter(index)) && { locked: true }),
    }));
    const common = {
      stem: at('noi_dung'),
      points: this.points(row, at('diem')),
      ...this.optional(row, at('chuong'), at('do_kho')),
    };

    if (!(SHEET_KINDS as readonly string[]).includes(kind)) {
      this.fail(row, 'type', `Cột loai phải là một trong: ${SHEET_KINDS.join(', ')}.`);
      return { type: 'mot_dap_an', ...common, options, correct: '' };
    }
    switch (kind as SheetKind) {
      case 'mot_dap_an':
      case 'nhieu_dap_an': {
        const correct = this.choiceAnswer(row, at('dap_an'), options.length);
        if (kind === 'mot_dap_an' && correct.length > 1) {
          // Keeping only the first letter would drop an answer without a word.
          this.fail(
            row,
            'correct',
            'Câu một đáp án chỉ ghi một chữ cái; nhiều đáp án thì đổi loai thành nhieu_dap_an.',
          );
          return { type: 'mot_dap_an', ...common, options, correct: '' };
        }
        return kind === 'nhieu_dap_an'
          ? { type: 'nhieu_dap_an', ...common, options, correct }
          : { type: 'mot_dap_an', ...common, options, correct: correct[0] ?? '' };
      }
      case 'keo_tha_dien':
        return {
          type: 'keo_tha',
          mode: 'dien_cho_trong',
          ...common,
          items: options,
          correct: this.blankAnswer(row, at('dap_an'), options.length),
        };
      case 'keo_tha_sap_xep':
        // The cards are written in their right order.
        return {
          type: 'keo_tha',
          mode: 'sap_xep',
          ...common,
          items: options,
          correctOrder: options.map((option) => option.id),
        };
      case 'noi_cap':
        return { type: 'noi_cap', ...common, ...this.pairs(row, choices) };
    }
  }

  private points(row: Row, written: string): number {
    if (written === '') return 1;
    if (/^\d+(?:[.,]\d+)?$/.test(written)) return Number(written.replace(',', '.'));
    this.fail(row, 'points', `Điểm "${written}" không phải là số, ví dụ "1" hoặc "0,5".`);
    return 1;
  }

  private optional(row: Row, chapter: string, written: string) {
    const difficulty = written === '' ? undefined : DIFFICULTY_WORDS[key(written)];
    if (written !== '' && !difficulty) {
      this.fail(row, 'difficulty', 'Độ khó phải là de, trung_binh hoặc kho.');
    }
    return {
      ...(chapter !== '' && { chapter }),
      ...(difficulty && { difficulty }),
    };
  }

  /** "B", "A, C" or "AC" → lower-case letters. */
  private letters(written: string): string[] {
    const tokens = written.split(/[\s,;]+/).filter(Boolean);
    const parts =
      tokens.length === 1 && /^[a-z]+$/i.test(tokens[0] ?? '') ? [...(tokens[0] ?? '')] : tokens;
    return parts.map((part) => part.toLowerCase());
  }

  private choiceAnswer(row: Row, written: string, count: number): string[] {
    if (written === '') {
      this.fail(
        row,
        'correct',
        'Cột dap_an trống: ghi chữ cái của lựa chọn đúng, ví dụ "B" hoặc "A, C".',
      );
      return [];
    }
    const letters = this.letters(written);
    const valid = letters.every((part) => /^[a-z]$/.test(part) && part.charCodeAt(0) - 97 < count);
    if (!valid) {
      this.fail(row, 'correct', `Đáp án "${written}" không khớp với các lựa chọn.`);
      return [];
    }
    return [...new Set(letters)];
  }

  /** "1=2; 2=4": blank 1 takes the 2nd card, blank 2 the 4th. */
  private blankAnswer(row: Row, written: string, count: number): Record<string, string> {
    const correct: Record<string, string> = {};
    for (const pair of written
      .split(/[;\n]+/)
      .map((part) => part.trim())
      .filter(Boolean)) {
      const match = /^(\d+)\s*=\s*(\d+)$/.exec(pair);
      const card = Number(match?.[2]);
      if (!match || card < 1 || card > count) {
        this.fail(
          row,
          'correct',
          `"${pair}" không hợp lệ: ghi "chỗ trống = số thứ tự thẻ", ví dụ "1=2; 2=4".`,
        );
        return {};
      }
      correct[match[1] ?? ''] = letter(card - 1);
    }
    return correct;
  }

  /** "Trái => Phải | Trái => Phải": every entry is a right pair. */
  private pairs(row: Row, choices: string[]) {
    const left: Option[] = [];
    const right: Option[] = [];
    const correct: Record<string, string> = {};
    for (const choice of choices) {
      const [l, r, ...rest] = choice.split('=>').map((part) => part.trim());
      if (!l || !r || rest.length > 0) {
        this.fail(row, 'left', `"${choice}" cần dạng "Trái => Phải".`);
        continue;
      }
      const number = left.length + 1;
      left.push({ id: `l${number}`, text: l });
      right.push({ id: `r${number}`, text: r });
      correct[`l${number}`] = `r${number}`;
    }
    return { left, right, correct };
  }

  /** Schema issues the reader has not already reported, with the row of the question. */
  private ruleErrors(row: Row, draft: QuestionDraftInput): QuestionError[] {
    const reported = new Set(row.errors.map((error) => error.field));
    // An unknown type was read as a placeholder: what the schema says of it means nothing.
    if (reported.has('type')) return [];
    // A pair that could not be read is missing from both columns.
    if (reported.has('left')) reported.add('right');
    return this.validator
      .validate([draft], [{ row: row.row }])
      .errors.filter((error) => !reported.has(error.field.split('.')[0] ?? ''))
      .map((error) => ({ ...error, question: row.question }));
  }

  private fail(row: Row, field: string, message: string): void {
    row.errors.push({ question: row.question, row: row.row, field, message });
  }
}
