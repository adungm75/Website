import {
  fillBlankAnswerSchema,
  matchingAnswerSchema,
  multipleChoiceAnswerSchema,
  orderingAnswerSchema,
  singleChoiceAnswerSchema,
} from '@app/shared';
import { EVERYTHING, NOTHING, own, type GradingStrategy, type Share } from './grading-strategy';

/** Right choice: all the points; anything else: none. */
export class SingleChoiceGrading implements GradingStrategy<{ correct: string }> {
  share(key: { correct: string }, answer: unknown): Share {
    const parsed = singleChoiceAnswerSchema.safeParse(answer);
    return parsed.success && parsed.data.choice === key.correct ? EVERYTHING : NOTHING;
  }
}

/**
 * Every right choice and no wrong one, or nothing. With `partialCredit`:
 * max(0, (right chosen − wrong chosen) / all right).
 */
export class MultipleChoiceGrading implements GradingStrategy<{
  correct: string[];
  partialCredit?: boolean;
}> {
  share(key: { correct: string[]; partialCredit?: boolean }, answer: unknown): Share {
    const parsed = multipleChoiceAnswerSchema.safeParse(answer);
    if (!parsed.success) return NOTHING;
    const right = new Set(key.correct);
    const chosen = new Set(parsed.data.choices);
    const rightChosen = [...chosen].filter((id) => right.has(id)).length;
    const wrongChosen = chosen.size - rightChosen;
    if (key.partialCredit) {
      return { earned: Math.max(0, rightChosen - wrongChosen), outOf: right.size };
    }
    return rightChosen === right.size && wrongChosen === 0 ? EVERYTHING : NOTHING;
  }
}

/** The share of blanks holding the right card. */
export class FillBlankGrading implements GradingStrategy<{ correct: Record<string, string> }> {
  share(key: { correct: Record<string, string> }, answer: unknown): Share {
    const parsed = fillBlankAnswerSchema.safeParse(answer);
    if (!parsed.success) return NOTHING;
    const blanks = Object.entries(key.correct);
    const earned = blanks.filter(([blank, card]) => own(parsed.data.blanks, blank) === card);
    return { earned: earned.length, outOf: blanks.length };
  }
}

/** The share of places holding the right card. */
export class OrderingGrading implements GradingStrategy<{ correctOrder: string[] }> {
  share(key: { correctOrder: string[] }, answer: unknown): Share {
    const parsed = orderingAnswerSchema.safeParse(answer);
    if (!parsed.success) return NOTHING;
    const earned = key.correctOrder.filter((card, place) => parsed.data.order[place] === card);
    return { earned: earned.length, outOf: key.correctOrder.length };
  }
}

/** The share of left items matched with their right item. */
export class MatchingGrading implements GradingStrategy<{ correct: Record<string, string> }> {
  share(key: { correct: Record<string, string> }, answer: unknown): Share {
    const parsed = matchingAnswerSchema.safeParse(answer);
    if (!parsed.success) return NOTHING;
    const pairs = Object.entries(key.correct);
    const earned = pairs.filter(([left, right]) => own(parsed.data.pairs, left) === right);
    return { earned: earned.length, outOf: pairs.length };
  }
}
