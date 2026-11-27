import { describe, expect, it } from 'vitest';
import { normalizeStem, questionDraftSchema, type QuestionDraft } from './question.schema';
import { QuestionValidator } from './question-validator';

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `Lựa chọn ${id}` }));

const SINGLE: QuestionDraft = {
  type: 'mot_dap_an',
  stem: 'Mô hình thác nước có mấy giai đoạn chính?',
  options: opts('a', 'b', 'c', 'd'),
  correct: 'b',
  points: 1,
};
const MULTIPLE: QuestionDraft = {
  type: 'nhieu_dap_an',
  stem: 'Những mô hình nào là mô hình lặp?',
  options: opts('a', 'b', 'c'),
  correct: ['a', 'c'],
  partialCredit: true,
  points: 2,
};
const FILL: QuestionDraft = {
  type: 'keo_tha',
  mode: 'dien_cho_trong',
  stem: 'Scrum có [[1]] và [[2]].',
  items: opts('i1', 'i2', 'i3'),
  correct: { '1': 'i1', '2': 'i3' },
  points: 1,
};
const ORDER: QuestionDraft = {
  type: 'keo_tha',
  mode: 'sap_xep',
  stem: 'Sắp xếp các bước của mô hình thác nước.',
  items: opts('i1', 'i2', 'i3'),
  correctOrder: ['i2', 'i1', 'i3'],
  points: 1,
};
const MATCH: QuestionDraft = {
  type: 'noi_cap',
  stem: 'Nối mẫu thiết kế với mục đích.',
  left: opts('l1', 'l2'),
  right: opts('r1', 'r2', 'r3'),
  correct: { l1: 'r2', l2: 'r1' },
  points: 1,
};

/** The messages of a failed parse, by the field they point at. */
function problems(value: unknown): Record<string, string[]> {
  const result = questionDraftSchema.safeParse(value);
  if (result.success) return {};
  const byPath: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    (byPath[issue.path.join('.')] ??= []).push(issue.message);
  }
  return byPath;
}

describe('questionDraftSchema · valid questions of every type', () => {
  it.each([
    ['mot_dap_an', SINGLE],
    ['nhieu_dap_an', MULTIPLE],
    ['keo_tha / dien_cho_trong', FILL],
    ['keo_tha / sap_xep', ORDER],
    ['noi_cap', MATCH],
  ])('accepts %s', (_name, draft) => {
    expect(questionDraftSchema.parse(draft)).toEqual(draft);
  });

  it('keeps chapter, difficulty and locked options', () => {
    const draft = {
      ...SINGLE,
      chapter: 'Chương 2',
      difficulty: 'kho',
      options: [...opts('a', 'b'), { id: 'c', text: 'Tất cả các đáp án trên', locked: true }],
    };
    expect(questionDraftSchema.parse(draft)).toEqual(draft);
  });

  it('trims the texts it keeps', () => {
    const parsed = questionDraftSchema.parse({ ...SINGLE, stem: '  Câu hỏi?  ' });
    expect(parsed.stem).toBe('Câu hỏi?');
  });
});

describe('questionDraftSchema · rules shared by every type (section 7.2)', () => {
  it('needs a stem', () => {
    expect(problems({ ...SINGLE, stem: '   ' })).toEqual({
      stem: ['Nội dung câu hỏi không được trống.'],
    });
  });

  it('needs points above zero', () => {
    expect(problems({ ...SINGLE, points: 0 })).toEqual({ points: ['Điểm phải lớn hơn 0.'] });
    expect(problems({ ...SINGLE, points: -1 })).toHaveProperty('points');
  });

  it('needs at least two choices, cards or pairs', () => {
    expect(problems({ ...SINGLE, options: opts('b') })).toEqual({
      options: ['Cần ít nhất 2 lựa chọn.'],
    });
    expect(problems({ ...ORDER, items: opts('i1'), correctOrder: ['i1'] })).toEqual({
      items: ['Cần ít nhất 2 thẻ.'],
    });
    expect(problems({ ...MATCH, left: opts('l1'), correct: { l1: 'r1' } })).toEqual({
      left: ['Cần ít nhất 2 cặp để nối.'],
    });
  });

  it('needs every choice to have a text and its own id', () => {
    expect(
      problems({ ...SINGLE, options: [...opts('a', 'b'), { id: 'b', text: 'Khác' }] }),
    ).toEqual({
      options: ['Mã lựa chọn "b" bị lặp.'],
    });
    expect(problems({ ...SINGLE, options: [{ id: 'a', text: ' ' }, ...opts('b')] })).toEqual({
      'options.0.text': ['Lựa chọn không được trống.'],
    });
  });

  it('rejects an unknown type', () => {
    expect(problems({ ...SINGLE, type: 'tu_luan' })).toHaveProperty('type');
  });
});

describe('questionDraftSchema · rules of each type', () => {
  it('mot_dap_an: exactly one right answer among the choices', () => {
    expect(problems({ ...SINGLE, correct: 'e' })).toEqual({
      correct: ['Đáp án đúng "e" không có trong các lựa chọn.'],
    });
    expect(problems({ ...SINGLE, correct: ['a', 'b'] })).toHaveProperty('correct');
  });

  it('nhieu_dap_an: at least one right answer, all among the choices', () => {
    expect(problems({ ...MULTIPLE, correct: [] })).toEqual({
      correct: ['Cần ít nhất 1 đáp án đúng.'],
    });
    expect(problems({ ...MULTIPLE, correct: ['a', 'x'] })).toEqual({
      correct: ['Đáp án đúng "x" không có trong các lựa chọn.'],
    });
    expect(problems({ ...MULTIPLE, correct: ['a', 'a'] })).toEqual({
      correct: ['Đáp án đúng "a" bị lặp.'],
    });
  });

  it('dien_cho_trong: every blank has an answer and every answer a blank', () => {
    expect(problems({ ...FILL, correct: { '1': 'i1' } })).toEqual({
      correct: ['Chỗ trống [[2]] chưa có đáp án.'],
    });
    expect(problems({ ...FILL, correct: { '1': 'i1', '2': 'i3', '3': 'i2' } })).toEqual({
      correct: ['Đáp án cho [[3]] nhưng nội dung không có chỗ trống này.'],
    });
    expect(problems({ ...FILL, correct: { '1': 'i1', '2': 'i9' } })).toEqual({
      correct: ['Đáp án của [[2]] là "i9", không có trong các thẻ.'],
    });
    expect(problems({ ...FILL, stem: 'Không có chỗ trống nào.', correct: {} })).toEqual({
      stem: ['Nội dung cần ít nhất một chỗ trống dạng [[1]].'],
    });
    expect(problems({ ...FILL, stem: 'Lặp [[1]] và [[1]].', correct: { '1': 'i1' } })).toEqual({
      stem: ['Chỗ trống [[1]] xuất hiện hơn một lần.'],
    });
  });

  it('sap_xep: correctOrder is a full permutation of the cards', () => {
    expect(problems({ ...ORDER, correctOrder: ['i2', 'i1'] })).toEqual({
      correctOrder: ['Thứ tự đúng phải gồm đủ các thẻ, mỗi thẻ đúng một lần.'],
    });
    expect(problems({ ...ORDER, correctOrder: ['i2', 'i1', 'i1'] })).toHaveProperty('correctOrder');
    expect(problems({ ...ORDER, correctOrder: ['i2', 'i1', 'i9'] })).toHaveProperty('correctOrder');
  });

  it('noi_cap: each left item matched to exactly one right item, one to one', () => {
    expect(problems({ ...MATCH, correct: { l1: 'r2' } })).toEqual({
      correct: ['Mục "l2" ở cột trái chưa được nối.'],
    });
    expect(problems({ ...MATCH, correct: { l1: 'r2', l2: 'r9' } })).toEqual({
      correct: ['Mục "l2" được nối với "r9", không có ở cột phải.'],
    });
    expect(problems({ ...MATCH, correct: { l1: 'r2', l2: 'r2', l3: 'r1' } })).toEqual({
      correct: ['Mục "l3" không có ở cột trái.', 'Mục "r2" ở cột phải được nối hai lần.'],
    });
  });
});

describe('questionDraftSchema · input from machines (AI, imported files)', () => {
  it('does not mistake built-in object names for answers', () => {
    const tricky = { ...MATCH, left: opts('constructor', 'toString'), correct: {} };
    expect(problems(tricky)).toEqual({
      correct: [
        'Mục "constructor" ở cột trái chưa được nối.',
        'Mục "toString" ở cột trái chưa được nối.',
      ],
    });
    const proto: unknown = JSON.parse(
      '{"type":"noi_cap","stem":"Nối","points":1,' +
        '"left":[{"id":"__proto__","text":"A"},{"id":"l2","text":"B"}],' +
        '"right":[{"id":"r1","text":"1"},{"id":"r2","text":"2"}],' +
        '"correct":{"__proto__":"r1","l2":"r2"}}',
    );
    expect(problems(proto)).toHaveProperty('correct');
  });

  it('ignores stray spaces around ids on both sides', () => {
    const draft = { ...SINGLE, options: [{ id: ' a ', text: 'A' }, ...opts('b')], correct: ' a ' };
    const parsed = questionDraftSchema.parse(draft);
    expect(parsed.type === 'mot_dap_an' && parsed.correct).toBe('a');
  });

  it('says what is wrong with the kind of question', () => {
    expect(problems({ ...SINGLE, type: 'tu_luan' })).toEqual({
      type: ['Loại câu phải là mot_dap_an, nhieu_dap_an, keo_tha hoặc noi_cap.'],
    });
    const noMode: Record<string, unknown> = { ...ORDER };
    delete noMode.mode;
    expect(problems(noMode)).toEqual({
      mode: ['Câu kéo thả cần kiểu dien_cho_trong (điền chỗ trống) hoặc sap_xep (sắp xếp).'],
    });
  });

  it('keeps points to hundredths, as grading rounds them', () => {
    for (const points of [0.25, 0.07, 1.15, 2.3, 0.1 + 0.2, 99.99]) {
      expect(problems({ ...SINGLE, points }), String(points)).toEqual({});
    }
    expect(problems({ ...SINGLE, points: 0.001 })).toEqual({
      points: ['Điểm chỉ có tối đa 2 chữ số thập phân.'],
    });
  });

  it('refuses an absurd number of choices', () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ id: `o${i}`, text: `${i}` }));
    expect(problems({ ...SINGLE, options: many, correct: 'o0' })).toEqual({
      options: ['Tối đa 20 lựa chọn.'],
    });
  });

  it('names cards and columns in their own words', () => {
    const items = [...opts('i1', 'i2'), { id: 'i1', text: 'x' }];
    expect(problems({ ...ORDER, items, correctOrder: ['i1', 'i2', 'i1'] })).toEqual({
      items: ['Mã thẻ "i1" bị lặp.'],
      correctOrder: ['Thứ tự đúng phải gồm đủ các thẻ, mỗi thẻ đúng một lần.'],
    });
    expect(problems({ ...MATCH, right: [...opts('r1', 'r2'), { id: 'r1', text: 'x' }] })).toEqual({
      right: ['Mã mục ở cột phải "r1" bị lặp.'],
    });
  });

  it('uses each card for one blank only', () => {
    expect(problems({ ...FILL, correct: { '1': 'i1', '2': 'i1' } })).toEqual({
      correct: ['Thẻ "i1" được dùng cho hai chỗ trống.'],
    });
  });
});

describe('QuestionValidator · a list from any source', () => {
  const validator = new QuestionValidator();

  it('keeps the good questions and numbers the faulty ones from 1', () => {
    const result = validator.validate([
      SINGLE,
      { ...MULTIPLE, correct: [] },
      ORDER,
      { ...SINGLE, points: 0 },
    ]);

    expect(result.questions).toEqual([SINGLE, ORDER]);
    expect(result.errors).toEqual([
      { question: 2, field: 'correct', message: 'Cần ít nhất 1 đáp án đúng.' },
      { question: 4, field: 'points', message: 'Điểm phải lớn hơn 0.' },
    ]);
  });

  it('tells the line or row of the original text when it is known', () => {
    const result = validator.validate(
      [
        { ...SINGLE, stem: '' },
        { ...SINGLE, correct: 'z' },
      ],
      [{ line: 12 }, { row: 5 }],
    );
    expect(result.errors).toEqual([
      { question: 1, line: 12, field: 'stem', message: 'Nội dung câu hỏi không được trống.' },
      {
        question: 2,
        row: 5,
        field: 'correct',
        message: 'Đáp án đúng "z" không có trong các lựa chọn.',
      },
    ]);
  });

  it('describes an error as a sentence a teacher can act on', () => {
    expect(
      QuestionValidator.describe({
        question: 3,
        line: 7,
        field: 'correct',
        message: 'Cần ít nhất 1 đáp án đúng.',
      }),
    ).toBe('Câu 3 (dòng 7), đáp án đúng: Cần ít nhất 1 đáp án đúng.');
    expect(
      QuestionValidator.describe({ question: 1, row: 4, field: 'points', message: 'X.' }),
    ).toBe('Câu 1 (hàng 4), điểm: X.');
    expect(
      QuestionValidator.describe({ question: 2, field: 'options.1.text', message: 'Y.' }),
    ).toBe('Câu 2, lựa chọn 2: Y.');
    expect(QuestionValidator.describe({ question: 2, field: '', message: 'Z.' })).toBe('Câu 2: Z.');
  });
});

describe('QuestionValidator · duplicates (section 7.2)', () => {
  const validator = new QuestionValidator();

  it('normalises a stem: NFC, lower case, single spaces', () => {
    // "ệ" written as e + combining marks versus the single precomposed character.
    const decomposed = 'Mô hình  THÁC NUÓC\n hiện đại ';
    expect(normalizeStem(decomposed)).toBe(normalizeStem('mô hình thác nuóc hiện đại'));
    expect(normalizeStem('  A   b\tC ')).toBe('a b c');
  });

  it('warns about questions repeated inside the list', () => {
    const again = { ...ORDER, stem: '  MÔ HÌNH thác nước có mấy   giai đoạn chính? ' };
    expect(validator.findDuplicates([SINGLE, MULTIPLE, again])).toEqual([
      { question: 3, duplicateOf: { question: 1 } },
    ]);
  });

  it('warns about questions already in the bank of the subject', () => {
    const bank = [{ id: 'q-42', stem: 'Những mô hình nào là   mô hình lặp?' }];
    expect(validator.findDuplicates([SINGLE, MULTIPLE], bank)).toEqual([
      { question: 2, duplicateOf: { bankQuestionId: 'q-42' } },
    ]);
  });

  it('finds nothing when every stem is different', () => {
    expect(validator.findDuplicates([SINGLE, MULTIPLE, FILL, ORDER, MATCH])).toEqual([]);
  });
});
