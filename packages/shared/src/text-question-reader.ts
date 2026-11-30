import type { Difficulty, Option, QuestionDraftInput } from './question.schema';
import { QuestionValidator, type QuestionError, type QuestionOrigin } from './question-validator';

/**
 * Reads questions written as plain text in the Aiken format loosened for Vietnamese
 * (section 8.11 of the guide):
 *
 * ```text
 * Câu 1. Stem, on one line or more
 * A. First choice
 * B) Second choice (cố định)
 * Đáp án: B          (or "Dap an:", "ANSWER:"; "A, C" makes a multiple-answer question)
 * Điểm: 0.5          (optional, like "Chương:" and "Độ khó:")
 * ```
 *
 * Questions are separated by a blank line, or simply follow the answer line. Pasted text and
 * the text of a Word file go through the same reader.
 */

/** One question as read, valid or not, with the line its stem starts on (or its row). */
export interface ReadQuestion extends QuestionOrigin {
  draft: QuestionDraftInput;
}

export interface ReadResult {
  questions: ReadQuestion[];
  /** Errors of the reading and of the common rules (section 7.2), each with its line. */
  errors: QuestionError[];
}

/** A reader of questions from one format of source (an Adapter, section 3.3). */
export interface QuestionReader<Source> {
  read(source: Source): ReadResult;
}

const PREFIX = /^(?:c[âa]u\s*\d+\s*[.:)]?\s*|\d+\s*[.)]\s+)/iu;
const OPTION = /^([a-z])\s*[.)]\s*(.*)$/iu;
const LOCKED = /\s*\((?:cố định|co dinh)\)\s*$/iu;
const ANSWER = /^(?:đáp án|dap an|answer)\s*:\s*(.*)$/iu;
const META = /^(điểm|diem|chương|chuong|độ khó|do kho)\s*:\s*(.*)$/iu;
/** "0.5" or "0,5"; not "0x10" nor "1e2", which `Number` would also take. */
const DECIMAL = /^\d+(?:[.,]\d+)?$/u;
/** "B. Mô hình phát triển tăng dần", as an answer copied with its text: the letter is enough. */
const ANSWER_WITH_TEXT = /^([a-z])\s*[.)]\s+\S/iu;

const nextLetter = (letter: string) => String.fromCharCode(letter.charCodeAt(0) + 1);

const DIFFICULTY_WORDS: Record<string, Difficulty> = {
  dễ: 'de',
  de: 'de',
  'trung bình': 'trung_binh',
  'trung binh': 'trung_binh',
  khó: 'kho',
  kho: 'kho',
};

/** What is known about one question while its lines are read. */
interface Block {
  question: number;
  line: number;
  stem: string[];
  options: { letter: string; text: string[]; line: number }[];
  answer?: { letters: string; line: number };
  points?: { value: number; line: number };
  chapter?: string;
  difficulty?: Difficulty;
  errors: QuestionError[];
}

export class TextQuestionReader implements QuestionReader<string> {
  constructor(private readonly validator = new QuestionValidator()) {}

  read(text: string): ReadResult {
    const blocks = this.split(text);
    const questions: ReadQuestion[] = [];
    const errors: QuestionError[] = [];
    for (const block of blocks) {
      const draft = this.toDraft(block);
      questions.push({ line: block.line, draft });
      errors.push(...block.errors, ...this.ruleErrors(block, draft));
    }
    return { questions, errors };
  }

  /** Cuts the text into questions, line by line, keeping each line number. */
  private split(text: string): Block[] {
    const lines = text.normalize('NFC').split(/\r\n|\r|\n/);
    const blocks: Block[] = [];
    let block: Block | undefined;
    let afterAnswer = false;

    lines.forEach((raw, index) => {
      const number = index + 1;
      const line = raw.trim();
      if (line === '') {
        block = undefined;
        return;
      }
      const meta = block ? META.exec(line) : null;
      if (block && meta) {
        this.readMeta(block, meta[1] ?? '', (meta[2] ?? '').trim(), number);
        return;
      }
      if (!block || afterAnswer) {
        // "Câu 1." alone on its line: the stem starts on the next one.
        const first = line.replace(PREFIX, '');
        block = {
          question: blocks.length + 1,
          line: number,
          stem: first === '' ? [] : [first],
          options: [],
          errors: [],
        };
        blocks.push(block);
        afterAnswer = false;
        return;
      }
      const answer = ANSWER.exec(line);
      if (answer) {
        block.answer = { letters: (answer[1] ?? '').trim(), line: number };
        afterAnswer = true;
        return;
      }
      const option = OPTION.exec(line);
      const last = block.options.at(-1);
      // The choices start at "A": before it, "e.g. …" or "I. …" are lines of the stem.
      if (option && (last || option[1]?.toLowerCase() === 'a')) {
        const letter = (option[1] ?? '').toLowerCase();
        if (
          last &&
          letter !== nextLetter(last.letter) &&
          !block.options.some((o) => o.letter === letter)
        ) {
          this.fail(
            block,
            number,
            'options',
            `Lựa chọn ${letter.toUpperCase()} không đúng thứ tự: sau ${last.letter.toUpperCase()} phải là ${nextLetter(last.letter).toUpperCase()}.`,
          );
        }
        block.options.push({ letter, text: [option[2] ?? ''], line: number });
        return;
      }
      // Not a choice: more of the stem, or more of the last choice.
      if (last) last.text.push(line);
      else block.stem.push(line);
    });
    return blocks;
  }

  private readMeta(block: Block, key: string, value: string, line: number): void {
    const name = key.toLowerCase();
    if (name === 'điểm' || name === 'diem') {
      if (DECIMAL.test(value)) {
        block.points = { value: Number(value.replace(',', '.')), line };
      } else {
        this.fail(block, line, 'points', `Điểm "${value}" không phải là số, ví dụ "1" hoặc "0,5".`);
      }
    } else if (name === 'chương' || name === 'chuong') {
      if (value !== '') block.chapter = value;
    } else {
      const difficulty = DIFFICULTY_WORDS[value.toLowerCase()];
      if (difficulty) block.difficulty = difficulty;
      else this.fail(block, line, 'difficulty', `Độ khó phải là "dễ", "trung bình" hoặc "khó".`);
    }
  }

  private toDraft(block: Block): QuestionDraftInput {
    const options: Option[] = [];
    const seen = new Set<string>();
    for (const option of block.options) {
      if (seen.has(option.letter)) {
        this.fail(
          block,
          option.line,
          'options',
          `Lựa chọn ${option.letter.toUpperCase()} bị lặp lại.`,
        );
        continue;
      }
      seen.add(option.letter);
      const joined = option.text.join('\n');
      const locked = LOCKED.test(joined);
      options.push({
        id: option.letter,
        text: joined.replace(LOCKED, ''),
        ...(locked && { locked: true }),
      });
    }
    if (block.options.length === 0) {
      this.fail(
        block,
        block.line,
        'options',
        'Không thấy lựa chọn nào: mỗi lựa chọn bắt đầu bằng "A." hoặc "A)".',
      );
    }

    const correct = this.readAnswer(block, seen);
    const common = {
      stem: block.stem.join('\n'),
      options,
      points: block.points?.value ?? 1,
      ...(block.chapter !== undefined && { chapter: block.chapter }),
      ...(block.difficulty !== undefined && { difficulty: block.difficulty }),
    };
    return correct.length > 1
      ? { type: 'nhieu_dap_an', ...common, correct }
      : { type: 'mot_dap_an', ...common, correct: correct[0] ?? '' };
  }

  /** The letters of the answer line, lower case; reports a missing or foreign one. */
  private readAnswer(block: Block, letters: ReadonlySet<string>): string[] {
    if (!block.answer) {
      this.fail(block, block.line, 'correct', 'Thiếu dòng "Đáp án:" sau các lựa chọn.');
      return [];
    }
    const { letters: written, line } = block.answer;
    const withText = ANSWER_WITH_TEXT.exec(written);
    // "B." or "A, C." end with a full stop that means nothing.
    const bare = withText ? (withText[1] ?? '') : written.replace(/[\s.]+$/u, '');
    const tokens = bare.split(/[\s,;]+/).filter(Boolean);
    // "AC" is read as A and C.
    const parts =
      tokens.length === 1 && /^[a-z]+$/iu.test(tokens[0] ?? '') ? [...(tokens[0] ?? '')] : tokens;
    if (parts.length === 0) {
      this.fail(block, line, 'correct', 'Dòng "Đáp án:" chưa ghi chữ cái của lựa chọn đúng.');
      return [];
    }
    const bad = parts.filter((part) => !/^[a-z]$/iu.test(part));
    if (bad.length > 0) {
      this.fail(
        block,
        line,
        'correct',
        `Đáp án "${written}" phải là chữ cái của lựa chọn, ví dụ "B" hoặc "A, C".`,
      );
      return [];
    }
    const correct = [...new Set(parts.map((part) => part.toLowerCase()))];
    // Without any choice there is nothing to check the letters against (reported once, above).
    if (letters.size === 0) return [];
    const missing = correct.filter((letter) => !letters.has(letter));
    if (missing.length > 0) {
      const names = missing.map((letter) => letter.toUpperCase()).join(', ');
      this.fail(block, line, 'correct', `Đáp án ${names} không có trong các lựa chọn.`);
      return [];
    }
    return correct;
  }

  /**
   * Issues of the common schema, placed on the line of the field they are about. Fields the
   * reader already reported are left out, so one mistake gives one message.
   */
  private ruleErrors(block: Block, draft: QuestionDraftInput): QuestionError[] {
    const reported = new Set(block.errors.map((error) => error.field));
    // No choice at all: every answer is foreign, which says nothing more.
    if (block.options.length === 0) reported.add('correct');
    const { errors } = this.validator.validate([draft]);
    return errors
      .filter((error) => !reported.has(error.field.split('.')[0] ?? ''))
      .map((error) => ({
        ...error,
        question: block.question,
        line: this.lineOf(block, error.field),
      }));
  }

  private lineOf(block: Block, field: string): number {
    const [name, index] = field.split('.');
    if (name === 'options' && index !== undefined) {
      return block.options[Number(index)]?.line ?? block.line;
    }
    if (name === 'correct') return block.answer?.line ?? block.line;
    if (name === 'points') return block.points?.line ?? block.line;
    return block.line;
  }

  private fail(block: Block, line: number, field: string, message: string): void {
    block.errors.push({ question: block.question, line, field, message });
  }
}
