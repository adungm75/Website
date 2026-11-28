import type { BankQuestion, ExamDetail, UpdateExamInput } from '@app/shared';

/** One question of the exam being edited; `points` is the text of its field. */
export interface DraftItem {
  question: BankQuestion;
  points: string;
  inBank: boolean;
}

export function fromExam(exam: ExamDetail): DraftItem[] {
  return exam.items.map((item) => ({
    question: item.question,
    points: String(item.points),
    inBank: item.inBank,
  }));
}

/** Adds questions at the end, each worth its default points; one already there is skipped. */
export function addQuestions(items: DraftItem[], questions: BankQuestion[]): DraftItem[] {
  const taken = new Set(items.map((item) => item.question.id));
  const added = questions
    .filter((question) => !taken.has(question.id))
    .map((question) => ({ question, points: String(question.draft.points), inBank: true }));
  return [...items, ...added];
}

/** Moves the item at `index` by `step` places (−1 up, +1 down); out of range does nothing. */
export function move(items: DraftItem[], index: number, step: -1 | 1): DraftItem[] {
  const target = index + step;
  if (target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

/** The points of a field, or undefined when it does not hold a number. */
export function parsePoints(text: string): number | undefined {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(value) ? value : undefined;
}

/** The sum of the points, in hundredths so that 0.1 + 0.2 shows as 0.3. */
export function totalPoints(items: DraftItem[]): number {
  return (
    items.reduce((sum, item) => sum + Math.round((parsePoints(item.points) ?? 0) * 100), 0) / 100
  );
}

/**
 * What `PATCH /api/exams/:id` gets for the list. A field that is not a number goes as 0, which
 * the server refuses with the place of that question.
 */
export function toItems(items: DraftItem[]): NonNullable<UpdateExamInput['items']> {
  return items.map((item) => ({
    questionId: item.question.id,
    points: parsePoints(item.points) ?? 0,
  }));
}

/** Whether the edited list differs from the saved exam (order, questions or points). */
export function isChanged(items: DraftItem[], exam: ExamDetail): boolean {
  const saved = exam.items.map((item) => `${item.question.id}:${item.points}`).join();
  return (
    toItems(items)
      .map((item) => `${item.questionId}:${item.points}`)
      .join() !== saved
  );
}
