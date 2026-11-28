import { describe, expect, it } from 'vitest';
import { cellState, formatRemaining, isAnswered, optionForKey } from './attempt-model';

describe('attempt model (US-27)', () => {
  it('knows when a question is answered', () => {
    expect(isAnswered(undefined)).toBe(false);
    expect(isAnswered({ choice: '' })).toBe(false);
    expect(isAnswered({ choice: 'a' })).toBe(true);
    expect(isAnswered({ choices: [] })).toBe(false);
    expect(isAnswered({ choices: ['a'] })).toBe(true);
    expect(isAnswered({ order: ['i2', 'i1'] })).toBe(true);
    expect(isAnswered({ blanks: { '1': '' } })).toBe(false);
    expect(isAnswered({ blanks: { '1': 'i1' } })).toBe(true);
    expect(isAnswered({ pairs: {} })).toBe(false);
    expect(isAnswered({ pairs: { l1: 'r2' } })).toBe(true);
  });

  it('gives each palette cell one of the four states, the current one first (criterion 2)', () => {
    expect(cellState(2, 2, true, true)).toBe('dang_xem');
    expect(cellState(0, 2, true, true)).toBe('danh_dau');
    expect(cellState(0, 2, true, false)).toBe('da_lam');
    expect(cellState(0, 2, false, false)).toBe('chua_lam');
  });

  it('maps 1–4 and A–D to the options, ignoring keys past the last one', () => {
    expect(optionForKey('1', 4)).toBe(0);
    expect(optionForKey('4', 4)).toBe(3);
    expect(optionForKey('5', 4)).toBeUndefined();
    expect(optionForKey('a', 4)).toBe(0);
    expect(optionForKey('D', 4)).toBe(3);
    expect(optionForKey('E', 4)).toBeUndefined();
    expect(optionForKey('ArrowLeft', 4)).toBeUndefined();
  });

  it('formats the time left', () => {
    expect(formatRemaining(32 * 60_000 + 15_000)).toBe('32:15');
    expect(formatRemaining(65 * 60_000 + 9_000)).toBe('1:05:09');
    expect(formatRemaining(400)).toBe('00:01');
    expect(formatRemaining(-5000)).toBe('00:00');
  });
});
