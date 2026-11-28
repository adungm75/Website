import { describe, expect, it } from 'vitest';
import { rightAnswerText } from './answer-text';

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `T ${id}` }));

describe('rightAnswerText', () => {
  it('names choices by their letter in the order shown', () => {
    expect(rightAnswerText({ options: opts('c', 'a', 'b') }, { correct: 'b' })).toEqual(['C. T b']);
    expect(rightAnswerText({ options: opts('c', 'a', 'b') }, { correct: ['a', 'c'] })).toEqual([
      'A. T c',
      'B. T a',
    ]);
  });

  it('gives the right order, the blanks and the pairs', () => {
    expect(rightAnswerText({ items: opts('x', 'y') }, { correctOrder: ['y', 'x'] })).toEqual([
      '1. T y',
      '2. T x',
    ]);
    expect(rightAnswerText({ items: opts('x', 'y') }, { correct: { '2': 'x', '1': 'y' } })).toEqual(
      ['Chỗ trống 1: T y', 'Chỗ trống 2: T x'],
    );
    expect(
      rightAnswerText({ left: opts('l1'), right: opts('r1', 'r2') }, { correct: { l1: 'r2' } }),
    ).toEqual(['T l1 → T r2']);
  });
});
