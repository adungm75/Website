import { z } from 'zod';
import { MAX_OPTIONS } from './question.schema';

/**
 * What a learner answers, one shape per kind of question (`TRA_LOI.tra_loi`, section 7.3).
 * Ids refer to the options, cards or match items of the question.
 */

const id = z.string().max(50);
/** A map of ids with at most as many keys as a question has items. */
const idMap = z
  .record(id, id)
  .refine((map) => Object.keys(map).length <= MAX_OPTIONS, `Tối đa ${MAX_OPTIONS} mục.`);

/** `mot_dap_an`: `{ "choice": "b" }` */
export const singleChoiceAnswerSchema = z.object({ choice: id });
export type SingleChoiceAnswer = z.infer<typeof singleChoiceAnswerSchema>;

/** `nhieu_dap_an`: `{ "choices": ["a", "c"] }` */
export const multipleChoiceAnswerSchema = z.object({ choices: z.array(id).max(MAX_OPTIONS) });
export type MultipleChoiceAnswer = z.infer<typeof multipleChoiceAnswerSchema>;

/** `keo_tha` / `dien_cho_trong`: blank number → card id, `{ "blanks": { "1": "i3" } }` */
export const fillBlankAnswerSchema = z.object({ blanks: idMap });
export type FillBlankAnswer = z.infer<typeof fillBlankAnswerSchema>;

/** `keo_tha` / `sap_xep`: `{ "order": ["i2", "i1", "i3"] }` */
export const orderingAnswerSchema = z.object({ order: z.array(id).max(MAX_OPTIONS) });
export type OrderingAnswer = z.infer<typeof orderingAnswerSchema>;

/** `noi_cap`: left id → right id, `{ "pairs": { "l1": "r2" } }` */
export const matchingAnswerSchema = z.object({ pairs: idMap });
export type MatchingAnswer = z.infer<typeof matchingAnswerSchema>;

export type LearnerAnswer =
  SingleChoiceAnswer | MultipleChoiceAnswer | FillBlankAnswer | OrderingAnswer | MatchingAnswer;
