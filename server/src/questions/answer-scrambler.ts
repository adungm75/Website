import type { QuestionDraft } from '@app/shared';
import { CryptoRandom, LockedShuffle, type RandomSource } from '../common/shuffle';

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
 * cards and of the right column is shuffled. The stored order carries no meaning: a learner
 * only ever receives items in the order of the attempt's own permutation (`PermutationBuilder`).
 * Choice questions are left alone: their order is the teacher's and their ids do not point at
 * the answer.
 */
export class AnswerScrambler {
  private readonly shuffler: LockedShuffle;

  constructor(private readonly random: RandomSource = new CryptoRandom()) {
    this.shuffler = new LockedShuffle(random);
  }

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
            items: this.shuffler.shuffle(items),
            correct: Object.fromEntries(
              Object.entries(draft.correct).map(([blank, item]) => [blank, ids(item)]),
            ),
          };
        }
        // A plain shuffle: refusing the right order would itself tell something (with two
        // cards, the stored order would always be the reverse of the answer).
        return {
          ...draft,
          items: this.shuffler.shuffle(items),
          correctOrder: draft.correctOrder.map(ids),
        };
      }
      case 'noi_cap': {
        const ids = this.renamer();
        return {
          ...draft,
          left: draft.left.map((item) => ({ ...item, id: ids(`left:${item.id}`) })),
          right: this.shuffler.shuffle(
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
}
