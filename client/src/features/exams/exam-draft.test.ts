import type { BankQuestion, ExamDetail } from '@app/shared';
import { describe, expect, it } from 'vitest';
import {
  addQuestions,
  fromExam,
  isChanged,
  move,
  parsePoints,
  toItems,
  totalPoints,
} from './exam-draft';

const question = (id: string, points = 1): BankQuestion => ({
  id,
  subjectId: 's1',
  source: 'soan_tay',
  createdBy: { id: 'gv', name: 'GV' },
  createdAt: '2026-11-16T03:00:00.000Z',
  canEdit: false,
  examCount: 1,
  draft: {
    type: 'mot_dap_an',
    stem: `Câu ${id}`,
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
    ],
    correct: 'a',
    points,
  },
});

const EXAM: ExamDetail = {
  id: 'e1',
  subject: { id: 's1', code: 'CNPM', name: 'CNPM' },
  title: 'Đề',
  status: 'nhap',
  questionCount: 2,
  totalPoints: 3,
  createdBy: { id: 'gv', name: 'GV' },
  createdAt: '2026-11-16T03:00:00.000Z',
  locked: false,
  description: null,
  items: [
    { points: 2, inBank: true, question: question('q1') },
    { points: 1, inBank: false, question: question('q2') },
  ],
};

const ids = (items: { question: { id: string } }[]) => items.map((item) => item.question.id);

describe('exam draft', () => {
  it('adds questions at the end with their default points, skipping those already there', () => {
    const items = addQuestions(fromExam(EXAM), [question('q2'), question('q3', 2.5)]);
    expect(ids(items)).toEqual(['q1', 'q2', 'q3']);
    expect(items.at(-1)).toMatchObject({ points: '2.5', inBank: true });
  });

  it('moves a question up and down, and not past either end', () => {
    const items = fromExam(EXAM);
    expect(ids(move(items, 1, -1))).toEqual(['q2', 'q1']);
    expect(ids(move(items, 0, 1))).toEqual(['q2', 'q1']);
    expect(move(items, 0, -1)).toBe(items);
    expect(move(items, 1, 1)).toBe(items);
  });

  it('reads points with a dot or a comma', () => {
    expect(parsePoints('1.5')).toBe(1.5);
    expect(parsePoints(' 0,25 ')).toBe(0.25);
    expect(parsePoints('')).toBeUndefined();
    expect(parsePoints('abc')).toBeUndefined();
  });

  it('adds the points without floating-point dust', () => {
    const items = fromExam(EXAM).map((item, index) => ({
      ...item,
      points: index === 0 ? '0.1' : '0.2',
    }));
    expect(totalPoints(items)).toBe(0.3);
  });

  it('knows when the list differs from the saved exam', () => {
    const items = fromExam(EXAM);
    expect(isChanged(items, EXAM)).toBe(false);
    expect(isChanged(move(items, 0, 1), EXAM)).toBe(true);
    expect(isChanged([{ ...items[0]!, points: '3' }, items[1]!], EXAM)).toBe(true);
    expect(toItems(items)).toEqual([
      { questionId: 'q1', points: 2 },
      { questionId: 'q2', points: 1 },
    ]);
  });
});
