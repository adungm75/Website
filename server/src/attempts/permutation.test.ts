import { splitQuestion, type QuestionDraft } from '@app/shared';
import { describe, expect, it } from 'vitest';
import { PermutationBuilder, type ExamItem, type Permutation } from './permutation';

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `T ${id}` }));

const DRAFTS: Record<string, QuestionDraft> = {
  q1: {
    type: 'mot_dap_an',
    stem: 'A?',
    options: [...opts('a', 'b', 'c'), { id: 'd', text: 'Tất cả', locked: true }],
    correct: 'b',
    points: 1,
  },
  q2: {
    type: 'nhieu_dap_an',
    stem: 'B?',
    options: opts('a', 'b', 'c', 'd', 'e'),
    correct: ['a'],
    points: 1,
  },
  q3: {
    type: 'keo_tha',
    mode: 'sap_xep',
    stem: 'Xếp',
    items: opts('i1', 'i2', 'i3', 'i4', 'i5'),
    correctOrder: ['i1', 'i2', 'i3', 'i4', 'i5'],
    points: 1,
  },
  q4: {
    type: 'noi_cap',
    stem: 'Nối',
    left: opts('l1', 'l2', 'l3', 'l4'),
    right: opts('r1', 'r2', 'r3', 'r4', 'r5'),
    correct: { l1: 'r1', l2: 'r2', l3: 'r3', l4: 'r4' },
    points: 1,
  },
  q5: {
    type: 'keo_tha',
    mode: 'dien_cho_trong',
    stem: '[[1]] [[2]]',
    items: opts('i1', 'i2', 'i3', 'i4'),
    correct: { '1': 'i1', '2': 'i2' },
    points: 1,
  },
};
const EXAM: ExamItem[] = Object.entries(DRAFTS).map(([id, draft]) => {
  const { type, content } = splitQuestion(draft);
  return { id, type, content };
});
const BOTH = { shuffleQuestions: true, shuffleOptions: true };
const builder = new PermutationBuilder(() => 'fixed-seed');

const listIds = (list: { id: string }[]) => list.map((item) => item.id);

describe('PermutationBuilder · made once, stored in hoan_vi (US-19 criterion 3)', () => {
  it('makes the same permutation from the same seed', () => {
    expect(builder.build(EXAM, 'abc', BOTH)).toEqual(builder.build(EXAM, 'abc', BOTH));
  });

  it('takes a new seed for every attempt and keeps it in the permutation', () => {
    const seeds = ['s1', 's2'];
    const twoAttempts = new PermutationBuilder(() => seeds.shift()!);
    expect(twoAttempts.create(EXAM, BOTH).seed).toBe('s1');
    expect(twoAttempts.create(EXAM, BOTH).seed).toBe('s2');
  });

  it('shuffles the questions and every list, keeping all of them', () => {
    const permutation = builder.build(EXAM, 'abc', BOTH);
    expect([...permutation.questions].sort()).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
    expect(Object.keys(permutation.lists).sort()).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
    expect([...permutation.lists.q4!.left!].sort()).toEqual(['l1', 'l2', 'l3', 'l4']);
    expect([...permutation.lists.q4!.right!].sort()).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
    expect([...permutation.lists.q3!.items!].sort()).toEqual(['i1', 'i2', 'i3', 'i4', 'i5']);
  });

  it('gives other orders to other attempts', () => {
    const orders = new Set(
      Array.from({ length: 20 }, (_, i) => {
        const permutation = builder.build(EXAM, `seed-${i}`, BOTH);
        return JSON.stringify([permutation.questions, permutation.lists.q2!.options]);
      }),
    );
    expect(orders.size).toBeGreaterThan(15);
  });

  it('keeps a locked choice in its place', () => {
    for (let i = 0; i < 20; i++) {
      expect(builder.build(EXAM, `seed-${i}`, BOTH).lists.q1!.options!.at(-1)).toBe('d');
    }
  });

  it('keeps the exam order and the teacher’s order when shuffling is off', () => {
    const permutation = builder.build(EXAM, 'abc', {
      shuffleQuestions: false,
      shuffleOptions: false,
    });
    expect(permutation.questions).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
    expect(permutation.lists.q2!.options).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(permutation.lists.q4!.right).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
  });

  it('still shuffles the cards of an ordering question, whose typed order may be the answer', () => {
    const orders = new Set(
      Array.from({ length: 10 }, (_, i) =>
        builder
          .build(EXAM, `seed-${i}`, { shuffleQuestions: false, shuffleOptions: false })
          .lists.q3!.items!.join(),
      ),
    );
    expect(orders.size).toBeGreaterThan(5);
  });

  it('can shuffle only the questions, or only the choices', () => {
    const onlyQuestions = builder.build(EXAM, 'abc', {
      shuffleQuestions: true,
      shuffleOptions: false,
    });
    expect(onlyQuestions.questions).toEqual(builder.build(EXAM, 'abc', BOTH).questions);
    expect(onlyQuestions.lists.q2!.options).toEqual(['a', 'b', 'c', 'd', 'e']);
    const onlyOptions = builder.build(EXAM, 'abc', {
      shuffleQuestions: false,
      shuffleOptions: true,
    });
    expect(onlyOptions.questions).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
    expect(onlyOptions.lists).toEqual(builder.build(EXAM, 'abc', BOTH).lists);
  });

  it('shuffles one question the same whatever else is in the exam', () => {
    const alone = builder.build([EXAM[1]!], 'abc', BOTH);
    expect(alone.lists.q2).toEqual(builder.build(EXAM, 'abc', BOTH).lists.q2);
  });
});

describe('PermutationBuilder.arrange · what the learner is shown', () => {
  it('lays out the questions and their lists in the stored order, without answers', () => {
    const permutation = builder.build(EXAM, 'abc', BOTH);
    // What the attempt keeps is plain JSON: arranging from a stored copy gives the same.
    const stored = JSON.parse(JSON.stringify(permutation)) as Permutation;
    const shown = builder.arrange(EXAM, stored);
    expect(shown.map((question) => question.id)).toEqual(permutation.questions);
    const q4 = shown.find((question) => question.id === 'q4')!;
    const content = q4.content as { left: { id: string }[]; right: { id: string }[] };
    expect(listIds(content.left)).toEqual(permutation.lists.q4!.left);
    expect(listIds(content.right)).toEqual(permutation.lists.q4!.right);
    expect(JSON.stringify(shown)).not.toMatch(/correct/);
  });

  it('does not shuffle again: arranging twice shows the same', () => {
    const permutation = builder.build(EXAM, 'abc', BOTH);
    expect(builder.arrange(EXAM, permutation)).toEqual(builder.arrange(EXAM, permutation));
  });
});
