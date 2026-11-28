import type { AnswerKey, QuestionType, StoredQuestion } from '@app/shared';
import type { GradingStrategy } from './grading-strategy';
import {
  FillBlankGrading,
  MatchingGrading,
  MultipleChoiceGrading,
  OrderingGrading,
  SingleChoiceGrading,
} from './strategies';

/** A kind of question as grading tells them apart: drag and drop has two. */
export type GradingKind = Exclude<QuestionType, 'keo_tha'> | 'dien_cho_trong' | 'sap_xep';

export type GradableQuestion = Pick<StoredQuestion, 'type' | 'content' | 'answerKey'>;

const DEFAULT_STRATEGIES: Record<GradingKind, GradingStrategy> = {
  mot_dap_an: new SingleChoiceGrading() as GradingStrategy,
  nhieu_dap_an: new MultipleChoiceGrading() as GradingStrategy,
  dien_cho_trong: new FillBlankGrading() as GradingStrategy,
  sap_xep: new OrderingGrading() as GradingStrategy,
  noi_cap: new MatchingGrading() as GradingStrategy,
};

/**
 * Grades answers (section 7.4): picks the strategy of the question's kind and turns its share
 * into points. Points are counted in hundredths, so every score is rounded once to two decimals
 * and a total is exactly the sum of its scores.
 */
export class Grader {
  constructor(
    private readonly strategies: Record<GradingKind, GradingStrategy> = DEFAULT_STRATEGIES,
  ) {}

  /** @param points what the question is worth in the exam (`DE_THI_CAU_HOI.diem`). */
  grade(question: GradableQuestion, answer: unknown, points: number): number {
    const { earned, outOf } = this.strategies[this.kindOf(question)].share(
      question.answerKey as AnswerKey,
      answer,
    );
    if (outOf <= 0 || earned <= 0) return 0;
    return Math.round((Grader.hundredths(points) * Math.min(earned, outOf)) / outOf) / 100;
  }

  /** `BAI_THI.diem`: the sum of the scores of an attempt. */
  total(scores: number[]): number {
    return scores.reduce((sum, score) => sum + Grader.hundredths(score), 0) / 100;
  }

  private kindOf(question: GradableQuestion): GradingKind {
    if (question.type !== 'keo_tha') return question.type;
    return (question.content as { mode: 'dien_cho_trong' | 'sap_xep' }).mode;
  }

  private static hundredths(value: number): number {
    return Math.round(value * 100);
  }
}
