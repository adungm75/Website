import type { AttemptView, LearnerAnswer } from '@app/shared';

export type AttemptQuestion = AttemptView['questions'][number];

/** Whether an answer says something: an empty choice or an empty map is no answer. */
export function isAnswered(answer: LearnerAnswer | undefined): boolean {
  if (!answer) return false;
  if ('choice' in answer) return answer.choice !== '';
  if ('choices' in answer) return answer.choices.length > 0;
  if ('order' in answer) return answer.order.length > 0;
  if ('blanks' in answer) return Object.values(answer.blanks).some(Boolean);
  return Object.values(answer.pairs).some(Boolean);
}

/** The four states of a cell of the question palette (sections 10.5 and 10.6). */
export type CellState = 'dang_xem' | 'danh_dau' | 'da_lam' | 'chua_lam';

export function cellState(
  index: number,
  current: number,
  answered: boolean,
  flagged: boolean,
): CellState {
  if (index === current) return 'dang_xem';
  if (flagged) return 'danh_dau';
  return answered ? 'da_lam' : 'chua_lam';
}

/** The option a key picks on a choice question: 1–9 or A–Z, by its place. */
export function optionForKey(key: string, optionCount: number): number | undefined {
  const digit = /^[1-9]$/.test(key) ? Number(key) - 1 : undefined;
  const letter = /^[a-z]$/i.test(key) ? key.toUpperCase().charCodeAt(0) - 65 : undefined;
  const index = digit ?? letter;
  return index !== undefined && index < optionCount ? index : undefined;
}

/** `32:15`, or `1:05:09` past an hour; never negative. */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const mmss = `${String(Math.floor((total % 3600) / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  return hours > 0 ? `${hours}:${mmss}` : mmss;
}
