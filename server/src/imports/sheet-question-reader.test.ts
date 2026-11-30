import { MAX_IMPORT_QUESTIONS, QUESTION_COLUMNS } from '@app/shared';
import { describe, expect, it } from 'vitest';
import type { Cell } from '../common/workbook';
import { SheetQuestionReader } from './sheet-question-reader';

const reader = new SheetQuestionReader();
const HEADER: Cell[] = [...QUESTION_COLUMNS];
const sheet = (...rows: Cell[][]) => [HEADER, ...rows];

describe('SheetQuestionReader', () => {
  it('reads the four types of question from their rows', () => {
    const result = reader.read(
      sheet(
        [
          'mot_dap_an',
          'Mô hình nào là mô hình lặp?',
          'Thác nước | Xoắn ốc | Chữ V',
          'B',
          1,
          'Chương 1',
          'de',
        ],
        [
          'nhieu_dap_an',
          'Hoạt động nào thuộc kỹ nghệ yêu cầu?',
          'Phỏng vấn | Viết mã | Thẩm định',
          'A, C',
          '0,5',
          null,
          'trung bình',
          null,
        ],
        [
          'keo_tha_dien',
          'Scrum có [[1]] và [[2]].',
          'Product Owner | Trưởng phòng | Scrum Master',
          '1=1; 2=3',
          2,
        ],
        [
          'keo_tha_sap_xep',
          'Sắp xếp các bước của thác nước.',
          'Yêu cầu | Thiết kế | Cài đặt | Kiểm thử',
        ],
        [
          'noi_cap',
          'Nối thuật ngữ với nghĩa.',
          'SRS => Đặc tả yêu cầu | UML => Ngôn ngữ mô hình hóa',
        ],
        [
          'mot_dap_an',
          'Chọn câu đúng.',
          'Một | Hai | Tất cả các đáp án trên',
          'A',
          null,
          null,
          null,
          'C',
        ],
      ),
    );
    expect(result.errors).toEqual([]);
    expect(result.questions.map((q) => q.row)).toEqual([2, 3, 4, 5, 6, 7]);
    const drafts = result.questions.map((q) => q.draft);
    expect(drafts[0]).toEqual({
      type: 'mot_dap_an',
      stem: 'Mô hình nào là mô hình lặp?',
      options: [
        { id: 'a', text: 'Thác nước' },
        { id: 'b', text: 'Xoắn ốc' },
        { id: 'c', text: 'Chữ V' },
      ],
      correct: 'b',
      points: 1,
      chapter: 'Chương 1',
      difficulty: 'de',
    });
    expect(drafts[1]).toMatchObject({
      type: 'nhieu_dap_an',
      correct: ['a', 'c'],
      points: 0.5,
      difficulty: 'trung_binh',
    });
    expect(drafts[1]).not.toHaveProperty('chapter');
    expect(drafts[2]).toEqual({
      type: 'keo_tha',
      mode: 'dien_cho_trong',
      stem: 'Scrum có [[1]] và [[2]].',
      items: [
        { id: 'a', text: 'Product Owner' },
        { id: 'b', text: 'Trưởng phòng' },
        { id: 'c', text: 'Scrum Master' },
      ],
      correct: { '1': 'a', '2': 'c' },
      points: 2,
    });
    expect(drafts[3]).toMatchObject({
      type: 'keo_tha',
      mode: 'sap_xep',
      correctOrder: ['a', 'b', 'c', 'd'],
    });
    expect(drafts[4]).toEqual({
      type: 'noi_cap',
      stem: 'Nối thuật ngữ với nghĩa.',
      left: [
        { id: 'l1', text: 'SRS' },
        { id: 'l2', text: 'UML' },
      ],
      right: [
        { id: 'r1', text: 'Đặc tả yêu cầu' },
        { id: 'r2', text: 'Ngôn ngữ mô hình hóa' },
      ],
      correct: { l1: 'r1', l2: 'r2' },
      points: 1,
    });
    expect(drafts[5]).toMatchObject({
      options: [{ id: 'a' }, { id: 'b' }, { id: 'c', locked: true }],
    });
  });

  it('finds the columns by their header, in any order and with accents', () => {
    const result = reader.read([
      ['Đáp án', 'Nội dung', 'Loại', 'Lựa chọn'],
      ['A', 'X?', 'mot_dap_an', '1 | 2'],
    ]);
    expect(result.errors).toEqual([]);
    expect(result.questions[0]?.draft).toMatchObject({ stem: 'X?', correct: 'a' });
  });

  it('skips blank rows and keeps the row numbers of Excel', () => {
    const result = reader.read(sheet([], ['mot_dap_an', 'X?', '1 | 2', 'A'], [null, ' ']));
    expect(result.questions.map((q) => q.row)).toEqual([3]);
  });

  it('reports each mistake with the question and its row', () => {
    const result = reader.read(
      sheet(
        ['mot_dap_an', 'X?', '1 | 2', 'C'],
        ['tu_luan', 'Y?', '1 | 2', 'A'],
        ['keo_tha_dien', 'Z [[1]]', '1 | 2', '1 = 5'],
        ['noi_cap', 'W?', 'SRS | UML => Mô hình'],
        ['mot_dap_an', 'V?', '1 | 2', 'A', 'nhiều'],
        ['mot_dap_an', 'U?', '1 | 2', 'A', null, null, 'rất khó'],
        ['mot_dap_an', 'T?', '1 | 2', ''],
      ),
    );
    expect(result.errors.map((e) => [e.question, e.row, e.field])).toEqual([
      [1, 2, 'correct'],
      [2, 3, 'type'],
      [3, 4, 'correct'],
      [4, 5, 'left'],
      [5, 6, 'points'],
      [6, 7, 'difficulty'],
      [7, 8, 'correct'],
    ]);
    expect(result.errors[1]?.message).toContain('keo_tha_dien');
  });

  it('reports what the common rules reject with its row', () => {
    const result = reader.read(sheet(['keo_tha_dien', 'Có [[1]] và [[2]].', '1 | 2', '1=1']));
    expect(result.errors).toEqual([
      expect.objectContaining({ question: 1, row: 2, field: 'correct' }),
    ]);
  });

  it('refuses a sheet without the columns it needs', () => {
    expect(() => reader.read([['Họ và tên', 'Email']])).toThrow(/loai/);
  });

  it('refuses more questions than one import may hold', () => {
    const rows = Array.from({ length: MAX_IMPORT_QUESTIONS + 1 }, (): Cell[] => [
      'mot_dap_an',
      'X?',
      '1 | 2',
      'A',
    ]);
    expect(() => reader.read(sheet(...rows))).toThrow(`tối đa ${MAX_IMPORT_QUESTIONS} câu`);
  });

  it('refuses several letters for a one-answer question rather than dropping one', () => {
    const result = reader.read(sheet(['mot_dap_an', 'X?', '1 | 2 | 3', 'A, C']));
    expect(result.errors).toEqual([
      expect.objectContaining({ question: 1, row: 2, field: 'correct' }),
    ]);
    expect(result.errors[0]?.message).toContain('nhieu_dap_an');
  });

  it('takes the type in any case and reports a locked letter without a choice', () => {
    const result = reader.read(
      sheet(
        ['MOT_DAP_AN', 'X?', '1 | 2', 'A'],
        ['mot_dap_an', 'Y?', '1 | 2', 'A', null, null, null, 'Z'],
      ),
    );
    expect(result.questions[0]?.draft.type).toBe('mot_dap_an');
    expect(result.errors).toEqual([
      expect.objectContaining({ question: 2, row: 3, field: 'options' }),
    ]);
  });

  it('explains a CSV separated by semicolons', () => {
    expect(() => reader.read([['loai;noi_dung;lua_chon;dap_an']])).toThrow(/dấu phẩy/);
  });
});
