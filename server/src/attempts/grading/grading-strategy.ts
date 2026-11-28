import type { AnswerKey } from '@app/shared';

/** How much of a question an answer gets right: `earned / outOf`, between 0 and 1. */
export interface Share {
  earned: number;
  outOf: number;
}

export const NOTHING: Share = { earned: 0, outOf: 1 };
export const EVERYTHING: Share = { earned: 1, outOf: 1 };

/**
 * Grades one kind of question (section 7.4). The answer comes from a learner, so it is
 * `unknown`: a strategy checks its shape and gives nothing for anything it cannot read.
 * The key comes from `CAU_HOI.dap_an`, which the common schema checked when it was saved.
 */
export interface GradingStrategy<Key extends AnswerKey = AnswerKey> {
  share(key: Key, answer: unknown): Share;
}

/** The right value of an answer map at `key`, read only from the map's own keys. */
export function own(map: Record<string, string>, key: string): string | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}
