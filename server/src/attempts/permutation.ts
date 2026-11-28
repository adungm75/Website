import { randomBytes } from 'node:crypto';
import type { LearnerQuestion, Option, QuestionContent, StoredQuestion } from '@app/shared';
import { shuffleWithLocks } from '../common/shuffle';

/** A question of an exam, in the exam's order, as the attempt needs it. */
export type ExamItem = { id: string } & Pick<StoredQuestion, 'type' | 'content'>;

type ListName = 'options' | 'items' | 'left' | 'right';

/**
 * `BAI_THI.hoan_vi`: made once when the attempt starts (section 7.5). It keeps the orders
 * themselves, not only the seed, so autosave, grading and review always see the same layout.
 */
export interface Permutation {
  seed: string;
  /** Question ids in the order shown. */
  questions: string[];
  /** Per question, the ids of each of its lists in the order shown. */
  lists: Record<string, Partial<Record<ListName, string[]>>>;
}

/** `CA_THI.cau_hinh.xao_tron_cau` and `xao_tron_dap_an`. */
export interface ShuffleOptions {
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
}

const isOrdering = (content: QuestionContent) => 'mode' in content && content.mode === 'sap_xep';

/** The lists of a question that are shown in some order. */
function listsOf(content: QuestionContent): Partial<Record<ListName, Option[]>> {
  if ('options' in content) return { options: content.options };
  if ('items' in content) return { items: content.items };
  return { left: content.left, right: content.right };
}

/** Lays out each attempt of an exam in an order of its own. */
export class PermutationBuilder {
  constructor(private readonly newSeed: () => string = () => randomBytes(16).toString('hex')) {}

  /** A fresh permutation for a new attempt. */
  create(exam: ExamItem[], options: ShuffleOptions): Permutation {
    return this.build(exam, this.newSeed(), options);
  }

  /**
   * Every order comes from the seed and what it orders, so one question's order does not depend
   * on what else the exam holds.
   */
  build(exam: ExamItem[], seed: string, options: ShuffleOptions): Permutation {
    const order = <T extends { id: string; locked?: boolean }>(
      list: T[],
      what: string,
      shuffle: boolean,
    ) => (shuffle ? shuffleWithLocks(list, `${seed}:${what}`) : list).map((item) => item.id);
    return {
      seed,
      questions: order(exam, 'questions', options.shuffleQuestions),
      lists: Object.fromEntries(
        exam.map((question) => [
          question.id,
          Object.fromEntries(
            Object.entries(listsOf(question.content)).map(([name, list]) => [
              name,
              // The cards of an ordering question are always shuffled: in the order the
              // teacher typed them they would often be the answer itself.
              order(
                list,
                `${question.id}:${name}`,
                options.shuffleOptions || isOrdering(question.content),
              ),
            ]),
          ),
        ]),
      ),
    };
  }

  /** The questions as the learner sees them: in the stored order, shown part only. */
  arrange(exam: ExamItem[], permutation: Permutation): LearnerQuestion[] {
    const byId = new Map(exam.map((question) => [question.id, question]));
    return permutation.questions.flatMap((id) => {
      const question = byId.get(id);
      if (!question) return [];
      const lists = permutation.lists[id] ?? {};
      const content = { ...question.content } as Record<string, unknown>;
      for (const [name, list] of Object.entries(listsOf(question.content))) {
        const ids = lists[name as ListName];
        if (ids) content[name] = PermutationBuilder.inOrder(list, ids);
      }
      return [{ id, type: question.type, content: content as QuestionContent }];
    });
  }

  /** `list` in the order of `ids`; anything `ids` does not name keeps its place at the end. */
  private static inOrder(list: Option[], ids: string[]): Option[] {
    const place = new Map(ids.map((id, index) => [id, index]));
    const rank = list.map((item, index) => place.get(item.id) ?? ids.length + index);
    return list
      .map((item, index) => ({ item, rank: rank[index]! }))
      .sort((a, b) => a.rank - b.rank)
      .map(({ item }) => item);
  }
}
