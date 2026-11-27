import { normalizeStem, questionDraftSchema, type QuestionDraft } from './question.schema';

/** Where a question was in the original text: a line (pasted text, Word) or a row (Excel). */
export interface QuestionSource {
  line?: number;
  row?: number;
}

/** One broken rule of one question, numbered from 1 as the teacher counts them. */
export interface QuestionError extends QuestionSource {
  question: number;
  /** Dotted path of the field, for example `correct` or `options.0.text`. */
  field: string;
  message: string;
}

export interface ValidationResult {
  /** The questions that passed, cleaned (texts trimmed), in their original order. */
  questions: QuestionDraft[];
  errors: QuestionError[];
}

/** A question repeated in the list, or already in the bank of the subject. */
export interface DuplicateWarning {
  question: number;
  duplicateOf: { question: number } | { bankQuestionId: string };
}

/** Names of the fields as a teacher knows them. */
const FIELD_NAMES: Record<string, string> = {
  type: 'loại câu',
  mode: 'kiểu kéo thả',
  stem: 'nội dung',
  points: 'điểm',
  chapter: 'chương',
  difficulty: 'độ khó',
  options: 'các lựa chọn',
  items: 'các thẻ',
  left: 'cột trái',
  right: 'cột phải',
  correct: 'đáp án đúng',
  correctOrder: 'thứ tự đúng',
  partialCredit: 'chấm điểm từng phần',
};
const ITEM_NAMES: Record<string, string> = {
  options: 'lựa chọn',
  items: 'thẻ',
  left: 'mục cột trái',
  right: 'mục cột phải',
};

/** `options.1.text` → "lựa chọn 2"; `correct` → "đáp án đúng". */
function fieldName(field: string): string {
  const [list, index] = field.split('.');
  if (list && index !== undefined && ITEM_NAMES[list]) {
    return `${ITEM_NAMES[list]} ${Number(index) + 1}`;
  }
  return FIELD_NAMES[field] ?? field;
}

/**
 * Checks a list of questions from any source against the common schema (section 7.2) and
 * spots duplicates. Used by the question bank, the importers and the AI assistant alike.
 */
export class QuestionValidator {
  /** @param sources the line or row of each question in its original text, if known. */
  validate(drafts: readonly unknown[], sources: readonly QuestionSource[] = []): ValidationResult {
    const questions: QuestionDraft[] = [];
    const errors: QuestionError[] = [];
    drafts.forEach((draft, index) => {
      const result = questionDraftSchema.safeParse(draft);
      if (result.success) {
        questions.push(result.data);
        return;
      }
      for (const issue of result.error.issues) {
        errors.push({
          question: index + 1,
          ...sources[index],
          field: issue.path.join('.'),
          message: issue.message,
        });
      }
    });
    return { questions, errors };
  }

  /**
   * Questions whose stem, once normalised, equals the stem of a question already in the bank
   * or of an earlier question in the list. A warning only: the teacher may add them anyway.
   */
  findDuplicates(
    drafts: readonly Pick<QuestionDraft, 'stem'>[],
    bank: readonly { id: string; stem: string }[] = [],
  ): DuplicateWarning[] {
    const inBank = new Map(bank.map((question) => [normalizeStem(question.stem), question.id]));
    const inList = new Map<string, number>();
    const warnings: DuplicateWarning[] = [];
    drafts.forEach((draft, index) => {
      const key = normalizeStem(draft.stem);
      const bankQuestionId = inBank.get(key);
      const earlier = inList.get(key);
      if (bankQuestionId !== undefined) {
        warnings.push({ question: index + 1, duplicateOf: { bankQuestionId } });
      } else if (earlier !== undefined) {
        warnings.push({ question: index + 1, duplicateOf: { question: earlier } });
      }
      if (earlier === undefined) inList.set(key, index + 1);
    });
    return warnings;
  }

  /** "Câu 3 (dòng 7), đáp án đúng: …", in the words a teacher uses. */
  static describe(error: QuestionError): string {
    const where =
      error.line !== undefined
        ? ` (dòng ${error.line})`
        : error.row !== undefined
          ? ` (hàng ${error.row})`
          : '';
    const field = error.field ? `, ${fieldName(error.field)}` : '';
    return `Câu ${error.question}${where}${field}: ${error.message}`;
  }
}
