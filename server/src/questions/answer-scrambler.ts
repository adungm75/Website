import type { Option, QuestionDraft } from '@app/shared';
import { randomInt } from 'node:crypto';

/** Where randomness comes from; tests supply a fixed sequence. */
export interface RandomSource {
  /** An integer in [0, max). */
  int(max: number): number;
}

export class CryptoRandom implements RandomSource {
  int(max: number): number {
    return randomInt(max);
  }
}

const ID_CHARS = '0123456789abcdefghijklmnopqrstuvwxyz';
const ID_LENGTH = 8;

const toName = (digits: number[]) => `k${digits.map((digit) => ID_CHARS[digit]).join('')}`;

/** The digits of the next number in base 36 (wrapping around). */
function increment(digits: number[]): number[] {
  const next = [...digits];
  for (let i = next.length - 1; i >= 0; i--) {
    next[i] = (next[i]! + 1) % ID_CHARS.length;
    if (next[i] !== 0) break;
  }
  return next;
}

/**
 * Makes the shown part of a question (`noi_dung`) say nothing about its answer before it is
 * stored (US-17 criterion 5). The editor numbers pairs `l1↔r1`, `l2↔r2` and keeps ordering
 * cards in their right order; a learner reading those ids or that order would know the answer
 * without ever seeing `dap_an`. So cards and match items get opaque ids, and the stored order of
 * cards and of the right column is shuffled. The stored order carries no meaning: from
 * increment 3 a learner only ever receives items in the order of the attempt's own permutation. Choice questions are left alone: their order is
 * the teacher's and their ids do not point at the answer. Each attempt is shuffled again in
 * increment 3 (section 7.5).
 */
export class AnswerScrambler {
  constructor(private readonly random: RandomSource = new CryptoRandom()) {}

  scramble(draft: QuestionDraft): QuestionDraft {
    switch (draft.type) {
      case 'mot_dap_an':
      case 'nhieu_dap_an':
        return draft;
      case 'keo_tha': {
        const ids = this.renamer();
        const items = draft.items.map((item) => ({ ...item, id: ids(item.id) }));
        if (draft.mode === 'dien_cho_trong') {
          return {
            ...draft,
            items: this.shuffle(items),
            correct: Object.fromEntries(
              Object.entries(draft.correct).map(([blank, item]) => [blank, ids(item)]),
            ),
          };
        }
        // A plain shuffle: refusing the right order would itself tell something (with two
        // cards, the stored order would always be the reverse of the answer).
        return { ...draft, items: this.shuffle(items), correctOrder: draft.correctOrder.map(ids) };
      }
      case 'noi_cap': {
        const ids = this.renamer();
        return {
          ...draft,
          left: draft.left.map((item) => ({ ...item, id: ids(`left:${item.id}`) })),
          right: this.shuffle(
            draft.right.map((item) => ({ ...item, id: ids(`right:${item.id}`) })),
          ),
          correct: Object.fromEntries(
            Object.entries(draft.correct).map(([left, right]) => [
              ids(`left:${left}`),
              ids(`right:${right}`),
            ]),
          ),
        };
      }
    }
  }

  /**
   * Maps each old id to a new random one, the same every time it is asked again. No counter in
   * the name: a sequence number would give the original order, and so the answer, away.
   */
  private renamer(): (old: string) => string {
    const names = new Map<string, string>();
    const taken = new Set<string>();
    return (old) => {
      const known = names.get(old);
      if (known) return known;
      let digits = Array.from({ length: ID_LENGTH }, () => this.random.int(ID_CHARS.length));
      // A clash is all but impossible with real randomness; step to the next free name.
      while (taken.has(toName(digits))) digits = increment(digits);
      const name = toName(digits);
      names.set(old, name);
      taken.add(name);
      return name;
    };
  }

  /** Fisher–Yates over the unlocked items; a `locked` item keeps its place (section 7.5). */
  private shuffle(list: Option[]): Option[] {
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
