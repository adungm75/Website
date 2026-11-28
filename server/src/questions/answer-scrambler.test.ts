import { questionDraftSchema, type QuestionDraft } from '@app/shared';
import { describe, expect, it } from 'vitest';
import type { RandomSource } from '../common/shuffle';
import { AnswerScrambler } from './answer-scrambler';

/** A deterministic source: walks through a fixed sequence. */
class SequenceRandom implements RandomSource {
  private index = 0;
  constructor(private readonly values: number[]) {}
  int(max: number): number {
    return this.values[this.index++ % this.values.length]! % max;
  }
}

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `Mục ${id}` }));

const ORDER: QuestionDraft = {
  type: 'keo_tha',
  mode: 'sap_xep',
  stem: 'Xếp',
  items: opts('i1', 'i2', 'i3', 'i4'),
  correctOrder: ['i1', 'i2', 'i3', 'i4'],
  points: 1,
};
const MATCH: QuestionDraft = {
  type: 'noi_cap',
  stem: 'Nối',
  left: opts('l1', 'l2', 'l3'),
  right: opts('r1', 'r2', 'r3', 'r4'),
  correct: { l1: 'r1', l2: 'r2', l3: 'r3' },
  points: 1,
};
const FILL: QuestionDraft = {
  type: 'keo_tha',
  mode: 'dien_cho_trong',
  stem: '[[1]] rồi [[2]]',
  items: opts('i1', 'i2', 'i3'),
  correct: { '1': 'i1', '2': 'i2' },
  points: 1,
};

/** Texts in the right order, whatever the ids: what the question means. */
const meaningOfOrder = (draft: QuestionDraft) =>
  draft.type === 'keo_tha' && draft.mode === 'sap_xep'
    ? draft.correctOrder.map((id) => draft.items.find((item) => item.id === id)!.text)
    : [];
const meaningOfPairs = (draft: QuestionDraft) =>
  draft.type === 'noi_cap'
    ? Object.entries(draft.correct).map(([l, r]) => [
        draft.left.find((item) => item.id === l)!.text,
        draft.right.find((item) => item.id === r)!.text,
      ])
    : [];

const scrambler = new AnswerScrambler(new SequenceRandom([5, 1, 7, 2, 9, 0, 3, 8, 4, 6]));

describe('AnswerScrambler · nothing in the shown part gives the answer away (US-17 criterion 5)', () => {
  it('keeps an ordering question meaning the same, with opaque ids and no telling order', () => {
    const scrambled = scrambler.scramble(ORDER);
    expect(questionDraftSchema.parse(scrambled)).toEqual(scrambled);
    expect(meaningOfOrder(scrambled)).toEqual(meaningOfOrder(ORDER));
    if (scrambled.type !== 'keo_tha' || scrambled.mode !== 'sap_xep') throw new Error();
    // Their ids say nothing about the right order.
    for (const item of scrambled.items) expect(item.id).toMatch(/^k[0-9a-z]{8}$/);
  });

  it('keeps a matching question meaning the same, with opaque ids on both sides', () => {
    const scrambled = scrambler.scramble(MATCH);
    expect(questionDraftSchema.parse(scrambled)).toEqual(scrambled);
    expect(meaningOfPairs(scrambled)).toEqual(meaningOfPairs(MATCH));
    if (scrambled.type !== 'noi_cap') throw new Error();
    for (const item of [...scrambled.left, ...scrambled.right]) {
      expect(item.id).toMatch(/^k[0-9a-z]{8}$/);
    }
    // The left column keeps the teacher's order; the right one is shuffled.
    expect(scrambled.left.map((item) => item.text)).toEqual(['Mục l1', 'Mục l2', 'Mục l3']);
    expect(scrambled.right.map((item) => item.text)).not.toEqual([
      'Mục r1',
      'Mục r2',
      'Mục r3',
      'Mục r4',
    ]);
  });

  it('keeps every blank answered by the same card text', () => {
    const scrambled = scrambler.scramble(FILL);
    expect(questionDraftSchema.parse(scrambled)).toEqual(scrambled);
    if (scrambled.type !== 'keo_tha' || scrambled.mode !== 'dien_cho_trong') throw new Error();
    const textOf = (id: string) => scrambled.items.find((item) => item.id === id)!.text;
    expect(textOf(scrambled.correct['1']!)).toBe('Mục i1');
    expect(textOf(scrambled.correct['2']!)).toBe('Mục i2');
  });

  it('leaves choice questions alone: their order is the teacher’s and ids tell nothing', () => {
    const single: QuestionDraft = {
      type: 'mot_dap_an',
      stem: 'Chọn',
      options: opts('a', 'b', 'c'),
      correct: 'c',
      points: 1,
    };
    expect(scrambler.scramble(single)).toEqual(single);
  });

  it('keeps locked items where they are', () => {
    const locked: QuestionDraft = {
      ...MATCH,
      right: [...opts('r1', 'r2', 'r3'), { id: 'r4', text: 'Không mục nào', locked: true }],
    } as QuestionDraft;
    const scrambled = scrambler.scramble(locked);
    if (scrambled.type !== 'noi_cap') throw new Error();
    expect(scrambled.right.at(-1)).toMatchObject({ text: 'Không mục nào', locked: true });
  });

  it('gives different ids to every item of a question', () => {
    const scrambled = new AnswerScrambler(new SequenceRandom([0])).scramble(MATCH);
    if (scrambled.type !== 'noi_cap') throw new Error();
    const ids = [...scrambled.left, ...scrambled.right].map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
