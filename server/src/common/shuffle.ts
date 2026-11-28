import { randomInt } from 'node:crypto';

/** Where randomness comes from; tests supply a fixed sequence. */
export interface RandomSource {
  /** An integer in [0, max). */
  int(max: number): number;
}

/** Unpredictable: for ids and seeds. */
export class CryptoRandom implements RandomSource {
  int(max: number): number {
    return randomInt(max);
  }
}

/**
 * Repeatable: the same seed always gives the same sequence (sfc32 seeded by cyrb128), so an
 * attempt's order can be made again from `hoan_vi.seed`. Not for anything secret.
 */
export class SeededRandom implements RandomSource {
  private state: [number, number, number, number];

  constructor(seed: string) {
    this.state = SeededRandom.hash(seed);
  }

  int(max: number): number {
    return Math.floor((this.next() / 2 ** 32) * max);
  }

  /** sfc32: the next unsigned 32-bit number. */
  private next(): number {
    let [a, b, c, d] = this.state;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    this.state = [a, b, c, d];
    return t >>> 0;
  }

  /** cyrb128: four 32-bit words from a string. */
  private static hash(seed: string): [number, number, number, number] {
    let h1 = 1779033703;
    let h2 = 3144134277;
    let h3 = 1013904242;
    let h4 = 2773480762;
    for (let i = 0; i < seed.length; i++) {
      const k = seed.charCodeAt(i);
      h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
      h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
      h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
      h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
    h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
    h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    h1 ^= h2 ^ h3 ^ h4;
    h2 ^= h1;
    h3 ^= h1;
    h4 ^= h1;
    return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
  }
}

/** Fisher–Yates over the unlocked items; a `locked` item keeps its place (section 7.5). */
export class LockedShuffle {
  constructor(private readonly random: RandomSource) {}

  shuffle<T extends { locked?: boolean }>(list: readonly T[]): T[] {
    const free = list.flatMap((item, index) => (item.locked ? [] : [index]));
    const moving = free.map((index) => list[index]!);
    for (let i = moving.length - 1; i > 0; i--) {
      const j = this.random.int(i + 1);
      [moving[i], moving[j]] = [moving[j]!, moving[i]!];
    }
    const result = [...list];
    free.forEach((index, n) => (result[index] = moving[n]!));
    return result;
  }
}

/** The pure shuffle of section 7.5: same list and seed, same order. */
export function shuffleWithLocks<T extends { locked?: boolean }>(
  list: readonly T[],
  seed: string,
): T[] {
  return new LockedShuffle(new SeededRandom(seed)).shuffle(list);
}
