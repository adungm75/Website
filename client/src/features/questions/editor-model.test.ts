import type { QuestionDraft } from '@app/shared';
import { describe, expect, it } from 'vitest';
import { blanksOf, emptyModel, fromDraft, nextId, toDraft, type EditorModel } from './editor-model';

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `T ${id}` }));

const DRAFTS: QuestionDraft[] = [
  { type: 'mot_dap_an', stem: 'A?', options: opts('a', 'b'), correct: 'b', points: 1 },
  {
    type: 'nhieu_dap_an',
    stem: 'B?',
    options: [...opts('a', 'b'), { id: 'c', text: 'Tất cả', locked: true }],
    correct: ['a', 'c'],
    partialCredit: true,
    points: 2,
    chapter: 'Chương 1',
    difficulty: 'kho',
  },
  {
    type: 'keo_tha',
    mode: 'dien_cho_trong',
    stem: '[[1]] và [[2]]',
    items: opts('i1', 'i2', 'i3'),
    correct: { '1': 'i3', '2': 'i1' },
    points: 1,
  },
  {
    type: 'keo_tha',
    mode: 'sap_xep',
    stem: 'Xếp',
    items: opts('i1', 'i2', 'i3'),
    correctOrder: ['i3', 'i1', 'i2'],
    points: 1,
  },
  {
    type: 'noi_cap',
    stem: 'Nối',
    left: opts('l1', 'l2'),
    right: opts('r1', 'r2', 'r3'),
    correct: { l1: 'r2', l2: 'r3' },
    points: 1,
  },
];

describe('editor model', () => {
  it('turns every kind of question into an editor model and back', () => {
    for (const draft of DRAFTS) {
      const back = toDraft(fromDraft(draft));
      if (draft.type === 'keo_tha' && draft.mode === 'sap_xep') {
        // The editor keeps the cards in their right order; the stored order is that order.
        expect(back).toEqual({ ...draft, items: opts('i3', 'i1', 'i2') });
      } else if (draft.type === 'noi_cap') {
        // Distractors follow the pairs on the right.
        expect(back).toEqual({ ...draft, right: opts('r2', 'r3', 'r1') });
      } else {
        expect(back).toEqual(draft);
      }
    }
  });

  it('starts a new question with two empty choices and one point', () => {
    const model = emptyModel('mot_dap_an');
    expect(toDraft(model)).toEqual({
      type: 'mot_dap_an',
      stem: '',
      options: [
        { id: 'a', text: '' },
        { id: 'b', text: '' },
      ],
      correct: '',
      points: 1,
    });
  });

  it('keeps stem, points, chapter and difficulty when the kind changes', () => {
    const model: EditorModel = { ...fromDraft(DRAFTS[1]!), kind: 'noi_cap' };
    expect(toDraft(model)).toMatchObject({
      type: 'noi_cap',
      stem: 'B?',
      points: 2,
      chapter: 'Chương 1',
      difficulty: 'kho',
    });
  });

  it('gives a new distractor an id no pair already uses', () => {
    const model = emptyModel('noi_cap');
    const taken = [...model.pairs.map((pair) => pair.right), ...model.distractors];
    expect(nextId(taken, 'r')).toBe('r3');
  });

  it('reads the blanks of a stem in order, once each', () => {
    expect(blanksOf('Có [[2]], rồi [[1]], lại [[2]].')).toEqual(['2', '1']);
    expect(blanksOf('Không có')).toEqual([]);
  });

  it('answers only the blanks that the stem still has', () => {
    const model = fromDraft(DRAFTS[2]!);
    const draft = toDraft({ ...model, stem: 'Chỉ còn [[1]]' });
    expect(draft).toMatchObject({ correct: { '1': 'i3' } });
  });

  it('opens a draft question without its answer as having none chosen', () => {
    const model = fromDraft({
      type: 'mot_dap_an',
      stem: 'X?',
      options: [
        { id: 'a', text: '1' },
        { id: 'b', text: '2' },
      ],
      correct: '',
      points: 1,
    });
    expect(model.correct).toEqual([]);
    expect(toDraft({ ...model, kind: 'nhieu_dap_an', correct: ['a'] })).toMatchObject({
      correct: ['a'],
    });
  });
});
