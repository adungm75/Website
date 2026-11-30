import type { Difficulty, Option, QuestionDraft, QuestionType } from '@app/shared';

/** The five things a teacher picks from: four types, the drag-and-drop type in two modes. */
export type QuestionKind = 'mot_dap_an' | 'nhieu_dap_an' | 'dien_cho_trong' | 'sap_xep' | 'noi_cap';

export const KIND_LABELS: Record<QuestionKind, string> = {
  mot_dap_an: 'Một đáp án',
  nhieu_dap_an: 'Nhiều đáp án',
  dien_cho_trong: 'Kéo thả – điền chỗ trống',
  sap_xep: 'Kéo thả – sắp xếp',
  noi_cap: 'Nối cặp',
};

/** The four stored types, as the filters name them. */
export const TYPE_LABELS: Record<QuestionType, string> = {
  mot_dap_an: 'Một đáp án',
  nhieu_dap_an: 'Nhiều đáp án',
  keo_tha: 'Kéo thả',
  noi_cap: 'Nối cặp',
};

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  de: 'Dễ',
  trung_binh: 'Trung bình',
  kho: 'Khó',
};

export const kindOf = (draft: Pick<QuestionDraft, 'type'> & { mode?: string }): QuestionKind =>
  draft.type === 'keo_tha' ? (draft.mode as QuestionKind) : draft.type;

/** One pair of a matching question, with its two sides. */
export interface Pair {
  left: Option;
  right: Option;
}

/**
 * Everything the editor holds, for every kind at once, so that switching kinds keeps what was
 * typed. `toDraft` picks the parts of the chosen kind.
 */
export interface EditorModel {
  kind: QuestionKind;
  stem: string;
  points: number;
  chapter: string;
  difficulty: Difficulty | '';
  /** Choices (one or several answers). */
  options: Option[];
  correct: string[];
  partialCredit: boolean;
  /** Cards (fill in the blanks): any order. Cards (ordering): in the right order. */
  items: Option[];
  /** Blank number → card id. */
  blanks: Record<string, string>;
  pairs: Pair[];
  /** Right-hand items no left item is matched with. */
  distractors: Option[];
}

const BLANK = /\[\[(\d+)\]\]/g;

/** Blank numbers of a stem, in order of appearance, each once. */
export function blanksOf(stem: string): string[] {
  return [...new Set([...stem.matchAll(BLANK)].map((match) => match[1]!))];
}

/** The next id of a list: `a`, `b`… for choices, `i1`, `i2`… for cards. */
export function nextId(list: readonly Option[], prefix: 'letter' | 'i' | 'l' | 'r'): string {
  const taken = new Set(list.map((option) => option.id));
  if (prefix === 'letter') {
    for (let code = 97; code < 123; code++) {
      const id = String.fromCharCode(code);
      if (!taken.has(id)) return id;
    }
  }
  const letter = prefix === 'letter' ? 'o' : prefix;
  for (let n = 1; ; n++) if (!taken.has(`${letter}${n}`)) return `${letter}${n}`;
}

const option = (id: string): Option => ({ id, text: '' });

export function emptyModel(kind: QuestionKind = 'mot_dap_an'): EditorModel {
  return {
    kind,
    stem: '',
    points: 1,
    chapter: '',
    difficulty: '',
    options: [option('a'), option('b')],
    correct: [],
    partialCredit: false,
    items: [option('i1'), option('i2')],
    blanks: {},
    pairs: [
      { left: option('l1'), right: option('r1') },
      { left: option('l2'), right: option('r2') },
    ],
    distractors: [],
  };
}

export function fromDraft(draft: QuestionDraft): EditorModel {
  const model: EditorModel = {
    ...emptyModel(kindOf(draft)),
    stem: draft.stem,
    points: draft.points,
    chapter: draft.chapter ?? '',
    difficulty: draft.difficulty ?? '',
  };
  switch (draft.type) {
    case 'mot_dap_an':
      return { ...model, options: draft.options, correct: draft.correct ? [draft.correct] : [] };
    case 'nhieu_dap_an':
      return {
        ...model,
        options: draft.options,
        correct: draft.correct,
        partialCredit: draft.partialCredit ?? false,
      };
    case 'keo_tha':
      if (draft.mode === 'dien_cho_trong') {
        return { ...model, items: draft.items, blanks: draft.correct };
      }
      return {
        ...model,
        items: draft.correctOrder.map((id) => draft.items.find((item) => item.id === id)!),
      };
    case 'noi_cap': {
      const used = new Set(Object.values(draft.correct));
      return {
        ...model,
        pairs: draft.left.map((left) => ({
          left,
          right: draft.right.find((item) => item.id === draft.correct[left.id]) ?? option(''),
        })),
        distractors: draft.right.filter((item) => !used.has(item.id)),
      };
    }
  }
}

/** The question the editor currently describes; checking it is the schema's job. */
export function toDraft(model: EditorModel): QuestionDraft {
  const common = {
    stem: model.stem,
    points: model.points,
    ...(model.chapter.trim() && { chapter: model.chapter }),
    ...(model.difficulty && { difficulty: model.difficulty }),
  };
  switch (model.kind) {
    case 'mot_dap_an':
      return {
        type: 'mot_dap_an',
        ...common,
        options: model.options,
        correct: model.correct[0] ?? '',
      };
    case 'nhieu_dap_an':
      return {
        type: 'nhieu_dap_an',
        ...common,
        options: model.options,
        correct: model.correct,
        ...(model.partialCredit && { partialCredit: true }),
      };
    case 'dien_cho_trong': {
      const blanks = blanksOf(model.stem);
      return {
        type: 'keo_tha',
        mode: 'dien_cho_trong',
        ...common,
        items: model.items,
        correct: Object.fromEntries(
          blanks
            .filter((blank) => model.blanks[blank])
            .map((blank) => [blank, model.blanks[blank]!]),
        ),
      };
    }
    case 'sap_xep':
      return {
        type: 'keo_tha',
        mode: 'sap_xep',
        ...common,
        items: model.items,
        correctOrder: model.items.map((item) => item.id),
      };
    case 'noi_cap':
      return {
        type: 'noi_cap',
        ...common,
        left: model.pairs.map((pair) => pair.left),
        right: [...model.pairs.map((pair) => pair.right), ...model.distractors],
        correct: Object.fromEntries(model.pairs.map((pair) => [pair.left.id, pair.right.id])),
      };
  }
}
