import { describe, expect, it } from 'vitest';
import { LockedShuffle, SeededRandom, shuffleWithLocks } from './shuffle';

type Item = { id: string; locked?: boolean };
const items = (n: number): Item[] => Array.from({ length: n }, (_, i) => ({ id: `o${i + 1}` }));
const ids = (list: { id: string }[]) => list.map((item) => item.id);
const PINNED = ['o3', 'o1', 'o4', 'o2', 'o5', 'o6'];
const SEEDS = Array.from({ length: 50 }, (_, i) => `seed-${i}`);

describe('SeededRandom', () => {
  it('gives the same sequence for the same seed and stays in range', () => {
    const a = new SeededRandom('abc');
    const b = new SeededRandom('abc');
    const first = Array.from({ length: 100 }, () => a.int(7));
    expect(Array.from({ length: 100 }, () => b.int(7))).toEqual(first);
    expect(first.every((n) => Number.isInteger(n) && n >= 0 && n < 7)).toBe(true);
    expect(new Set(first).size).toBe(7);
  });

  it('gives another sequence for another seed', () => {
    const a = new SeededRandom('abc');
    const b = new SeededRandom('abd');
    const seq = (random: SeededRandom) => Array.from({ length: 20 }, () => random.int(1000));
    expect(seq(a)).not.toEqual(seq(b));
  });
});

describe('shuffleWithLocks (US-19)', () => {
  it('gives the same order for the same list and seed (criterion 1)', () => {
    for (const seed of SEEDS) {
      expect(shuffleWithLocks(items(8), seed)).toEqual(shuffleWithLocks(items(8), seed));
    }
  });

  it('gives today the order it gave when the seed was stored', () => {
    // Pinned: a change of the generator would give old seeds another order.
    expect(ids(shuffleWithLocks(items(6), 'abc'))).toEqual(PINNED);
  });

  it('does give other orders for other seeds', () => {
    const orders = new Set(SEEDS.map((seed) => ids(shuffleWithLocks(items(6), seed)).join()));
    expect(orders.size).toBeGreaterThan(30);
  });

  it('keeps a locked item where it is and moves the others (criterion 2)', () => {
    const list: Item[] = [...items(4), { id: 'all', locked: true }];
    const places = new Map<string, Set<number>>();
    for (const seed of SEEDS) {
      const shuffled = shuffleWithLocks(list, seed);
      expect(shuffled[4]).toEqual({ id: 'all', locked: true });
      expect(ids(shuffled).sort()).toEqual(ids(list).sort());
      shuffled.forEach((item, place) => {
        places.set(item.id, (places.get(item.id) ?? new Set()).add(place));
      });
    }
    // Over 50 seeds every free item has been in every free place.
    for (const id of ['o1', 'o2', 'o3', 'o4'])
      expect(places.get(id)).toEqual(new Set([0, 1, 2, 3]));
  });

  it('keeps locked items in the middle too', () => {
    const list: Item[] = [{ id: 'a' }, { id: 'b', locked: true }, { id: 'c' }, { id: 'd' }];
    for (const seed of SEEDS) expect(shuffleWithLocks(list, seed)[1]!.id).toBe('b');
  });

  it('leaves the list it is given unchanged', () => {
    const list = items(5);
    shuffleWithLocks(list, 'x');
    expect(ids(list)).toEqual(['o1', 'o2', 'o3', 'o4', 'o5']);
  });

  it('handles lists with nothing to move', () => {
    expect(shuffleWithLocks([], 'x')).toEqual([]);
    expect(shuffleWithLocks(items(1), 'x')).toEqual(items(1));
    const locked = [
      { id: 'a', locked: true },
      { id: 'b', locked: true },
    ];
    expect(shuffleWithLocks(locked, 'x')).toEqual(locked);
  });

  it('is the shuffle any random source can drive', () => {
    const fixed = { int: () => 0 };
    // j = 0 every step: Fisher–Yates rotates the list left by one.
    expect(ids(new LockedShuffle(fixed).shuffle(items(3)))).toEqual(['o2', 'o3', 'o1']);
  });
});
