import type { AiQuestion, Option, QuestionDraftInput } from '@app/shared';

/**
 * Turns a question in the flat shape of the AI answer into the common `QuestionDraft`
 * (section 7.1). Nothing is fixed here: a wrong answer is left wrong so that the common rules
 * report it and the request is tried again.
 */
export class AiQuestionMapper {
  toDraft(question: AiQuestion): QuestionDraftInput {
    const options: Option[] = question.options.map(({ id, text, locked }) => ({
      id,
      text,
      ...(locked && { locked: true }),
    }));
    const common = {
      stem: question.stem,
      points: question.points,
      difficulty: question.difficulty,
      ...(question.chapter.trim() !== '' && { chapter: question.chapter.trim() }),
    };
    switch (question.kind) {
      case 'mot_dap_an':
        return {
          type: 'mot_dap_an',
          ...common,
          options,
          // Two answers to a one-answer question: left empty for the rules to refuse.
          correct: question.correct.length === 1 ? question.correct[0]! : '',
        };
      case 'nhieu_dap_an':
        return { type: 'nhieu_dap_an', ...common, options, correct: question.correct };
      case 'keo_tha_dien':
        return {
          type: 'keo_tha',
          mode: 'dien_cho_trong',
          ...common,
          items: options,
          correct: Object.fromEntries(question.correct.map((id, index) => [String(index + 1), id])),
        };
      case 'keo_tha_sap_xep':
        return {
          type: 'keo_tha',
          mode: 'sap_xep',
          ...common,
          items: options,
          correctOrder: options.map((option) => option.id),
        };
      case 'noi_cap':
        return {
          type: 'noi_cap',
          ...common,
          left: options.map(({ id, text }) => ({ id, text })),
          right: question.right,
          // One right item per left item; any other count is left empty for the rules to refuse.
          correct:
            question.correct.length === options.length
              ? Object.fromEntries(
                  options.map((option, index) => [option.id, question.correct[index]!]),
                )
              : {},
        };
    }
  }
}
