import { splitQuestion, type QuestionDraft } from '@app/shared';
import { describe, expect, it } from 'vitest';
import { Grader } from './grader';

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `T ${id}` }));
const grader = new Grader();

/** Grades an answer to a draft, the way a stored question is graded. */
const grade = (draft: QuestionDraft, answer: unknown, points = draft.points) =>
  grader.grade(splitQuestion(draft), answer, points);

const SINGLE: QuestionDraft = {
  type: 'mot_dap_an',
  stem: 'A?',
  options: opts('a', 'b', 'c'),
  correct: 'b',
  points: 2,
};
const MULTIPLE: QuestionDraft = {
  type: 'nhieu_dap_an',
  stem: 'B?',
  options: opts('a', 'b', 'c', 'd'),
  correct: ['a', 'b', 'c'],
  points: 3,
};
const PARTIAL: QuestionDraft = { ...MULTIPLE, partialCredit: true } as QuestionDraft;
const FILL: QuestionDraft = {
  type: 'keo_tha',
  mode: 'dien_cho_trong',
  stem: '[[1]], [[2]] và [[3]]',
  items: opts('i1', 'i2', 'i3', 'i4'),
  correct: { '1': 'i1', '2': 'i2', '3': 'i3' },
  points: 1,
};
const ORDER: QuestionDraft = {
  type: 'keo_tha',
  mode: 'sap_xep',
  stem: 'Xếp',
  items: opts('i1', 'i2', 'i3', 'i4'),
  correctOrder: ['i1', 'i2', 'i3', 'i4'],
  points: 2,
};
const MATCH: QuestionDraft = {
  type: 'noi_cap',
  stem: 'Nối',
  left: opts('l1', 'l2', 'l3'),
  right: opts('r1', 'r2', 'r3', 'r4'),
  correct: { l1: 'r1', l2: 'r2', l3: 'r3' },
  points: 1.5,
};

describe('Grader · single choice (US-18 criterion 1)', () => {
  it('gives all the points for the right choice', () => {
    expect(grade(SINGLE, { choice: 'b' })).toBe(2);
  });

  it('gives nothing for a wrong choice, no choice or a malformed answer', () => {
    expect(grade(SINGLE, { choice: 'a' })).toBe(0);
    expect(grade(SINGLE, null)).toBe(0);
    expect(grade(SINGLE, undefined)).toBe(0);
    expect(grade(SINGLE, {})).toBe(0);
    expect(grade(SINGLE, { choice: ['b'] })).toBe(0);
    expect(grade(SINGLE, 'b')).toBe(0);
  });
});

describe('Grader · multiple choice (US-18 criterion 2)', () => {
  it('gives all the points only for every right choice and no wrong one', () => {
    expect(grade(MULTIPLE, { choices: ['c', 'a', 'b'] })).toBe(3);
    expect(grade(MULTIPLE, { choices: ['a', 'b'] })).toBe(0);
    expect(grade(MULTIPLE, { choices: ['a', 'b', 'c', 'd'] })).toBe(0);
    expect(grade(MULTIPLE, { choices: [] })).toBe(0);
  });

  it('counts a choice given twice once', () => {
    expect(grade(MULTIPLE, { choices: ['a', 'a', 'b', 'c'] })).toBe(3);
    expect(grade(PARTIAL, { choices: ['a', 'a', 'a'] })).toBe(1);
  });

  it('with partial credit gives points × max(0, (right − wrong) / all right)', () => {
    expect(grade(PARTIAL, { choices: ['a', 'b', 'c'] })).toBe(3);
    expect(grade(PARTIAL, { choices: ['a', 'b'] })).toBe(2); // 3 × 2/3
    expect(grade(PARTIAL, { choices: ['a', 'b', 'd'] })).toBe(1); // 3 × (2 − 1)/3
    expect(grade(PARTIAL, { choices: ['a', 'd'] })).toBe(0); // 3 × max(0, 0)
    expect(grade(PARTIAL, { choices: ['d'] })).toBe(0); // never below 0
    expect(grade(PARTIAL, { choices: [] })).toBe(0);
  });

  it('counts an id the question does not have as a wrong choice', () => {
    expect(grade(PARTIAL, { choices: ['a', 'b', 'zz'] })).toBe(1);
  });
});

describe('Grader · drag and drop and matching (US-18 criterion 3)', () => {
  it('fills blanks: points by the share of blanks with the right card', () => {
    expect(grade(FILL, { blanks: { '1': 'i1', '2': 'i2', '3': 'i3' } })).toBe(1);
    expect(grade(FILL, { blanks: { '1': 'i1', '2': 'i4' } })).toBe(0.33);
    expect(grade(FILL, { blanks: { '1': 'i1', '2': 'i2', '3': 'i4' } })).toBe(0.67);
    expect(grade(FILL, { blanks: {} })).toBe(0);
  });

  it('orders: points by the share of cards in their right place', () => {
    expect(grade(ORDER, { order: ['i1', 'i2', 'i3', 'i4'] })).toBe(2);
    expect(grade(ORDER, { order: ['i1', 'i2', 'i4', 'i3'] })).toBe(1);
    expect(grade(ORDER, { order: ['i4', 'i3', 'i2', 'i1'] })).toBe(0);
    expect(grade(ORDER, { order: ['i1'] })).toBe(0.5);
    // Giving one card in every place does not earn the others' places.
    expect(grade(ORDER, { order: ['i1', 'i1', 'i1', 'i1'] })).toBe(0.5);
    expect(grade(ORDER, { order: [] })).toBe(0);
  });

  it('matches: points by the share of right pairs; a distractor counts as wrong', () => {
    expect(grade(MATCH, { pairs: { l1: 'r1', l2: 'r2', l3: 'r3' } })).toBe(1.5);
    expect(grade(MATCH, { pairs: { l1: 'r1', l2: 'r4' } })).toBe(0.5);
    expect(grade(MATCH, { pairs: { l1: 'r2', l2: 'r1', l3: 'r4' } })).toBe(0);
    expect(grade(MATCH, { pairs: {} })).toBe(0);
  });

  it('ignores keys an answer makes up, such as names of the object prototype', () => {
    expect(grade(MATCH, { pairs: { constructor: 'r1', toString: 'r2', l1: 'r1' } })).toBe(0.5);
    // Hostile answers arrive as JSON, where `__proto__` is a key of its own.
    expect(grade(FILL, JSON.parse('{"blanks":{"__proto__":"i1","1":"i1","4":"i4"}}'))).toBe(0.33);
  });

  it('gives nothing for a map with more keys than a question can have', () => {
    const blanks = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [String(i), 'i1']));
    expect(grade(FILL, { blanks: { ...blanks, '1': 'i1' } })).toBe(0);
  });

  it('gives nothing for the answer shape of another kind of question', () => {
    expect(grade(MATCH, { blanks: { l1: 'r1' } })).toBe(0);
    expect(grade(ORDER, { choices: ['i1'] })).toBe(0);
    expect(grade(FILL, { order: ['i1'] })).toBe(0);
  });
});

describe('Grader · rounding and totals (US-18 criterion 4)', () => {
  it('rounds every score to two decimals', () => {
    const third = { ...FILL, points: 10 } as QuestionDraft;
    expect(grade(third, { blanks: { '1': 'i1' } })).toBe(3.33);
    expect(grade(third, { blanks: { '1': 'i1', '2': 'i2' } })).toBe(6.67);
    // Half of 0.01 rounds up, not down by a floating-point slip.
    expect(grade({ ...ORDER, points: 0.01 } as QuestionDraft, { order: ['i1', 'i2'] })).toBe(0.01);
    expect(grade({ ...MATCH, points: 1.15 } as QuestionDraft, { pairs: { l1: 'r1' } })).toBe(0.38);
  });

  it('grades on the points of the question in the exam, not its default', () => {
    expect(grade(SINGLE, { choice: 'b' }, 0.5)).toBe(0.5);
    expect(grade(FILL, { blanks: { '1': 'i1' } }, 4.5)).toBe(1.5);
  });

  it('adds the scores of an attempt into its total, with no floating-point dust', () => {
    expect(grader.total([0.1, 0.2])).toBe(0.3);
    expect(grader.total([0.33, 0.33, 0.34])).toBe(1);
    expect(grader.total([])).toBe(0);
  });
});
