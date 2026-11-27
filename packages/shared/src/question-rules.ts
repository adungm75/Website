import type {
  FillBlankDraft,
  MatchingDraft,
  MultipleChoiceDraft,
  Option,
  OrderingDraft,
  SingleChoiceDraft,
} from './question.schema';

/** A broken rule, pointing at the field of the question it concerns. */
export interface RuleIssue {
  path: (string | number)[];
  message: string;
}

/**
 * The rules of section 7.2 for one kind of question (Strategy: a new kind brings its own class
 * and leaves the others alone). They run after the shape of the question has been checked.
 */
export interface QuestionRules<Draft> {
  check(draft: Draft): RuleIssue[];
}

/** What an id is called in a message, by the list it belongs to. */
const ID_NAMES: Record<string, string> = {
  options: 'Mã lựa chọn',
  items: 'Mã thẻ',
  left: 'Mã mục ở cột trái',
  right: 'Mã mục ở cột phải',
};

/** Choices, cards and match items must each have their own id. */
function repeatedIds(list: readonly Option[], field: keyof typeof ID_NAMES): RuleIssue[] {
  const seen = new Set<string>();
  const issues: RuleIssue[] = [];
  for (const { id } of list) {
    if (seen.has(id)) issues.push({ path: [field], message: `${ID_NAMES[field]} "${id}" bị lặp.` });
    seen.add(id);
  }
  return issues;
}

/** Own keys only: `"constructor" in {}` is true, which would hide a missing answer. */
const has = (record: Record<string, string>, key: string) => Object.hasOwn(record, key);

const ids = (list: readonly Option[]) => new Set(list.map((option) => option.id));

export class SingleChoiceRules implements QuestionRules<SingleChoiceDraft> {
  check(draft: SingleChoiceDraft): RuleIssue[] {
    const issues = repeatedIds(draft.options, 'options');
    if (!ids(draft.options).has(draft.correct)) {
      issues.push({
        path: ['correct'],
        message: `Đáp án đúng "${draft.correct}" không có trong các lựa chọn.`,
      });
    }
    return issues;
  }
}

export class MultipleChoiceRules implements QuestionRules<MultipleChoiceDraft> {
  check(draft: MultipleChoiceDraft): RuleIssue[] {
    const issues = repeatedIds(draft.options, 'options');
    const known = ids(draft.options);
    const seen = new Set<string>();
    for (const answer of draft.correct) {
      if (seen.has(answer)) {
        issues.push({ path: ['correct'], message: `Đáp án đúng "${answer}" bị lặp.` });
      } else if (!known.has(answer)) {
        issues.push({
          path: ['correct'],
          message: `Đáp án đúng "${answer}" không có trong các lựa chọn.`,
        });
      }
      seen.add(answer);
    }
    return issues;
  }
}

/** Blanks are written `[[1]]`, `[[2]]`… in the stem. */
const BLANK = /\[\[(\d+)\]\]/g;

export class FillBlankRules implements QuestionRules<FillBlankDraft> {
  check(draft: FillBlankDraft): RuleIssue[] {
    const issues = repeatedIds(draft.items, 'items');
    const blanks: string[] = [];
    for (const [, blank] of draft.stem.matchAll(BLANK)) {
      if (blanks.includes(blank!)) {
        issues.push({ path: ['stem'], message: `Chỗ trống [[${blank}]] xuất hiện hơn một lần.` });
      } else {
        blanks.push(blank!);
      }
    }
    if (blanks.length === 0) {
      issues.push({ path: ['stem'], message: 'Nội dung cần ít nhất một chỗ trống dạng [[1]].' });
    }
    for (const blank of blanks) {
      if (!has(draft.correct, blank)) {
        issues.push({ path: ['correct'], message: `Chỗ trống [[${blank}]] chưa có đáp án.` });
      }
    }
    const known = ids(draft.items);
    const used = new Set<string>();
    for (const [blank, item] of Object.entries(draft.correct)) {
      if (!blanks.includes(blank)) {
        issues.push({
          path: ['correct'],
          message: `Đáp án cho [[${blank}]] nhưng nội dung không có chỗ trống này.`,
        });
      } else if (!known.has(item)) {
        issues.push({
          path: ['correct'],
          message: `Đáp án của [[${blank}]] là "${item}", không có trong các thẻ.`,
        });
      } else if (used.has(item)) {
        // A card dragged into a blank leaves the tray, so it can fill only one blank.
        issues.push({ path: ['correct'], message: `Thẻ "${item}" được dùng cho hai chỗ trống.` });
      }
      used.add(item);
    }
    return issues;
  }
}

export class OrderingRules implements QuestionRules<OrderingDraft> {
  check(draft: OrderingDraft): RuleIssue[] {
    const issues = repeatedIds(draft.items, 'items');
    const known = ids(draft.items);
    const order = new Set(draft.correctOrder);
    const isPermutation =
      draft.correctOrder.length === draft.items.length &&
      order.size === draft.correctOrder.length &&
      draft.correctOrder.every((item) => known.has(item));
    if (!isPermutation) {
      issues.push({
        path: ['correctOrder'],
        message: 'Thứ tự đúng phải gồm đủ các thẻ, mỗi thẻ đúng một lần.',
      });
    }
    return issues;
  }
}

/** One to one: each left item has exactly one right item, and no right item is used twice. */
export class MatchingRules implements QuestionRules<MatchingDraft> {
  check(draft: MatchingDraft): RuleIssue[] {
    const issues = [...repeatedIds(draft.left, 'left'), ...repeatedIds(draft.right, 'right')];
    const left = ids(draft.left);
    const right = ids(draft.right);
    for (const { id } of draft.left) {
      if (!has(draft.correct, id)) {
        issues.push({ path: ['correct'], message: `Mục "${id}" ở cột trái chưa được nối.` });
      }
    }
    const used = new Set<string>();
    const twice = new Set<string>();
    for (const [from, to] of Object.entries(draft.correct)) {
      if (!left.has(from)) {
        issues.push({ path: ['correct'], message: `Mục "${from}" không có ở cột trái.` });
        continue;
      }
      if (!right.has(to)) {
        issues.push({
          path: ['correct'],
          message: `Mục "${from}" được nối với "${to}", không có ở cột phải.`,
        });
        continue;
      }
      if (used.has(to)) twice.add(to);
      used.add(to);
    }
    for (const to of twice) {
      issues.push({ path: ['correct'], message: `Mục "${to}" ở cột phải được nối hai lần.` });
    }
    return issues;
  }
}
