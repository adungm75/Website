import { describe, expect, it } from 'vitest';
import type { QuestionDraft } from './question.schema';
import { joinQuestion, learnerView, splitQuestion } from './questions';

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `Lựa chọn ${id}` }));

const DRAFTS: QuestionDraft[] = [
  {
    type: 'mot_dap_an',
    stem: 'Một đáp án?',
    options: opts('a', 'b'),
    correct: 'a',
    points: 1,
    chapter: 'Chương 1',
    difficulty: 'de',
  },
  {
    type: 'nhieu_dap_an',
    stem: 'Nhiều đáp án?',
    options: opts('a', 'b', 'c'),
    correct: ['a', 'c'],
    partialCredit: true,
    points: 2,
  },
  {
    type: 'keo_tha',
    mode: 'dien_cho_trong',
    stem: 'Điền [[1]].',
    items: opts('i1', 'i2'),
    correct: { '1': 'i2' },
    points: 1,
  },
  {
    type: 'keo_tha',
    mode: 'sap_xep',
    stem: 'Sắp xếp.',
    items: opts('i1', 'i2'),
    correctOrder: ['i2', 'i1'],
    points: 1.5,
  },
  {
    type: 'noi_cap',
    stem: 'Nối.',
    left: opts('l1', 'l2'),
    right: opts('r1', 'r2'),
    correct: { l1: 'r2', l2: 'r1' },
    points: 1,
  },
];

/** Every key that gives an answer away. */
const ANSWER_KEYS = ['correct', 'correctOrder', 'partialCredit'];

describe('splitQuestion / joinQuestion · CAU_HOI.noi_dung and CAU_HOI.dap_an (section 7.1)', () => {
  it.each(DRAFTS.map((draft) => [draft.type, draft] as const))(
    'stores a %s question in two parts and gets it back unchanged',
    (_type, draft) => {
      const stored = splitQuestion(draft);
      expect(joinQuestion(stored)).toEqual(draft);
    },
  );

  it('keeps every answer out of the displayed part', () => {
    for (const draft of DRAFTS) {
      const { content } = splitQuestion(draft);
      for (const key of ANSWER_KEYS) expect(content).not.toHaveProperty(key);
    }
  });

  it('keeps the columns of the table outside both JSON parts', () => {
    const stored = splitQuestion(DRAFTS[0]!);
    expect(stored).toMatchObject({
      type: 'mot_dap_an',
      defaultPoints: 1,
      chapter: 'Chương 1',
      difficulty: 'de',
    });
    expect(stored.content).toEqual({ stem: 'Một đáp án?', options: opts('a', 'b') });
    expect(stored.answerKey).toEqual({ correct: 'a' });
  });
});

describe('learnerView · what a learner may receive (US-17 criterion 5)', () => {
  it('never carries the answer of any kind of question', () => {
    for (const draft of DRAFTS) {
      const view = learnerView({ id: 'q1', ...splitQuestion(draft) });
      const text = JSON.stringify(view);
      for (const key of ANSWER_KEYS) expect(text).not.toContain(`"${key}"`);
      expect(view).not.toHaveProperty('answerKey');
    }
  });

  it('carries what the learner needs to answer', () => {
    const view = learnerView({ id: 'q1', ...splitQuestion(DRAFTS[2]!) });
    expect(view).toEqual({
      id: 'q1',
      type: 'keo_tha',
      content: { mode: 'dien_cho_trong', stem: 'Điền [[1]].', items: opts('i1', 'i2') },
    });
  });
});
