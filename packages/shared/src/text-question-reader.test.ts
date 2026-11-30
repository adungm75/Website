import { describe, expect, it } from 'vitest';
import { TextQuestionReader } from './text-question-reader';

const reader = new TextQuestionReader();

/** The example of section 8.11 of the guide. */
const EXAMPLE = `Câu 1. Mô hình quy trình nào chia hệ thống thành nhiều bản tăng trưởng,
mỗi bản giao một phần chức năng chạy được?
A. Mô hình thác nước
B. Mô hình phát triển tăng dần
C. Mô hình chữ V
D. Mô hình xoắn ốc
Đáp án: B

Câu 2. Những hoạt động nào thuộc giai đoạn kỹ nghệ yêu cầu?
A) Phỏng vấn người dùng để thu thập yêu cầu
B) Viết kiểm thử đơn vị cho từng hàm
C) Kiểm tra tính hợp lệ và tính nhất quán của yêu cầu
D) Triển khai hệ thống lên máy chủ
ANSWER: A, C`;

describe('TextQuestionReader', () => {
  it('reads the example of the guide: one answer and several answers', () => {
    const result = reader.read(EXAMPLE);
    expect(result.errors).toEqual([]);
    expect(result.questions).toHaveLength(2);
    expect(result.questions[0]).toEqual({
      line: 1,
      draft: {
        type: 'mot_dap_an',
        stem: 'Mô hình quy trình nào chia hệ thống thành nhiều bản tăng trưởng,\nmỗi bản giao một phần chức năng chạy được?',
        options: [
          { id: 'a', text: 'Mô hình thác nước' },
          { id: 'b', text: 'Mô hình phát triển tăng dần' },
          { id: 'c', text: 'Mô hình chữ V' },
          { id: 'd', text: 'Mô hình xoắn ốc' },
        ],
        correct: 'b',
        points: 1,
      },
    });
    expect(result.questions[1]?.line).toBe(9);
    expect(result.questions[1]?.draft).toMatchObject({
      type: 'nhieu_dap_an',
      stem: 'Những hoạt động nào thuộc giai đoạn kỹ nghệ yêu cầu?',
      correct: ['a', 'c'],
    });
  });

  it('accepts every spelling of the answer line and of the prefix', () => {
    const text = [
      '1. Một cộng một bằng mấy?',
      'a. 1',
      'b. 2',
      'Dap an: b',
      '',
      'Câu 2: Hai cộng hai bằng mấy?',
      'A) 3',
      'B) 4',
      'đáp án : B',
      '',
      'Ba cộng ba bằng mấy?',
      'A. 6',
      'B. 7',
      'Answer: A',
    ].join('\n');
    const result = reader.read(text);
    expect(result.errors).toEqual([]);
    expect(result.questions.map((q) => q.draft.stem)).toEqual([
      'Một cộng một bằng mấy?',
      'Hai cộng hai bằng mấy?',
      'Ba cộng ba bằng mấy?',
    ]);
    expect(result.questions.map((q) => (q.draft as { correct: string }).correct)).toEqual([
      'b',
      'b',
      'a',
    ]);
  });

  it('counts questions separated by several blank lines and Windows line ends', () => {
    const text =
      'Câu 1. X?\r\nA. 1\r\nB. 2\r\nĐáp án: A\r\n\r\n\r\n   \r\nCâu 2. Y?\r\nA. 1\r\nB. 2\r\nĐáp án: B\r\n';
    const result = reader.read(text);
    expect(result.errors).toEqual([]);
    expect(result.questions.map((q) => q.line)).toEqual([1, 8]);
  });

  it('starts a new question after the answer line even without a blank line', () => {
    const text = 'Câu 1. X?\nA. 1\nB. 2\nĐáp án: A\nCâu 2. Y?\nA. 1\nB. 2\nĐáp án: B';
    const result = reader.read(text);
    expect(result.errors).toEqual([]);
    expect(result.questions.map((q) => q.line)).toEqual([1, 5]);
  });

  it('reads answers written without separators or with semicolons', () => {
    const text = 'X?\nA. 1\nB. 2\nC. 3\nĐáp án: AC\n\nY?\nA. 1\nB. 2\nC. 3\nĐáp án: B; C';
    const result = reader.read(text);
    expect(result.errors).toEqual([]);
    expect(result.questions.map((q) => (q.draft as { correct: string[] }).correct)).toEqual([
      ['a', 'c'],
      ['b', 'c'],
    ]);
  });

  it('reports a missing answer line with the question number and its line', () => {
    const text = 'Câu 1. X?\nA. 1\nB. 2\nĐáp án: A\n\nCâu 2. Y?\nA. 1\nB. 2';
    const result = reader.read(text);
    expect(result.questions).toHaveLength(2);
    expect(result.errors).toEqual([
      expect.objectContaining({ question: 2, line: 6, field: 'correct' }),
    ]);
    expect(result.errors[0]?.message).toMatch(/Đáp án/);
  });

  it('reports an answer that is not one of the choices on the answer line', () => {
    const text = 'X?\nA. 1\nB. 2\nĐáp án: E';
    const result = reader.read(text);
    expect(result.errors).toEqual([
      expect.objectContaining({ question: 1, line: 4, field: 'correct' }),
    ]);
    expect(result.errors[0]?.message).toContain('E');
  });

  it('reports a question without choices', () => {
    const result = reader.read('Phần mềm là gì?\nĐáp án: A');
    expect(result.errors).toEqual([
      expect.objectContaining({ question: 1, line: 1, field: 'options' }),
    ]);
  });

  it('reports a repeated choice letter on its line', () => {
    const result = reader.read('X?\nA. 1\nB. 2\nB. 3\nĐáp án: A');
    expect(result.errors).toEqual([
      expect.objectContaining({ question: 1, line: 4, field: 'options' }),
    ]);
  });

  it('reports what the common schema rejects, on the line of the field', () => {
    const result = reader.read('X?\nA. 1\nB. \nĐáp án: A');
    expect(result.errors).toEqual([
      expect.objectContaining({ question: 1, line: 3, field: 'options.1.text' }),
    ]);
  });

  it('sets points, chapter, difficulty and locked choices', () => {
    const text = [
      'Câu 1. Mô hình nào là mô hình lặp?',
      'A. Thác nước',
      'B. Xoắn ốc',
      'C. Tất cả các đáp án trên (cố định)',
      'Đáp án: B',
      'Điểm: 0,5',
      'Chương: 2',
      'Độ khó: trung bình',
      '',
      'Y?',
      'A. 1',
      'B. 2 (co dinh)',
      'Diem: 2',
      'Do kho: kho',
      'Dap an: A',
    ].join('\n');
    const result = reader.read(text);
    expect(result.errors).toEqual([]);
    expect(result.questions[0]?.draft).toMatchObject({
      points: 0.5,
      chapter: '2',
      difficulty: 'trung_binh',
      options: [
        { id: 'a', text: 'Thác nước' },
        { id: 'b', text: 'Xoắn ốc' },
        { id: 'c', text: 'Tất cả các đáp án trên', locked: true },
      ],
    });
    expect(result.questions[1]?.draft).toMatchObject({
      points: 2,
      difficulty: 'kho',
      options: [{ id: 'a' }, { id: 'b', text: '2', locked: true }],
    });
  });

  it('reports a wrong point or difficulty value on its line', () => {
    const text = 'X?\nA. 1\nB. 2\nĐáp án: A\nĐiểm: không\nĐộ khó: rất khó';
    const result = reader.read(text);
    expect(result.errors).toEqual([
      expect.objectContaining({ question: 1, line: 5, field: 'points' }),
      expect.objectContaining({ question: 1, line: 6, field: 'difficulty' }),
    ]);
  });

  it('keeps a choice written on several lines', () => {
    const result = reader.read('X?\nA. Dòng một\ncòn tiếp\nB. 2\nĐáp án: A');
    expect(result.errors).toEqual([]);
    expect(result.questions[0]?.draft).toMatchObject({
      options: [{ id: 'a', text: 'Dòng một\ncòn tiếp' }, { id: 'b' }],
    });
  });

  it('returns nothing for an empty text', () => {
    expect(reader.read('  \n\n ')).toEqual({ questions: [], errors: [] });
  });

  it('describes its errors in the words of a teacher', () => {
    const result = reader.read('X?\nA. 1\nB. 2');
    expect(result.errors.map((e) => e.message)).toEqual(['Thiếu dòng "Đáp án:" sau các lựa chọn.']);
  });

  it('keeps lines that only look like choices in the stem until the choice A', () => {
    const text = [
      'Câu 1. Cho các phát biểu:',
      'I. Kiểm thử đơn vị do lập trình viên làm.',
      'II. Kiểm thử chấp nhận do khách hàng làm.',
      'e.g. ví dụ thêm',
      'Số phát biểu đúng là?',
      'A. 1',
      'B. 2',
      'Đáp án: B',
    ];
    const result = reader.read(text.join('\n'));
    expect(result.errors).toEqual([]);
    expect(result.questions[0]?.draft).toMatchObject({
      stem: text.slice(0, 5).join('\n').replace('Câu 1. ', ''),
      options: [{ id: 'a' }, { id: 'b' }],
    });
  });

  it('reports a choice out of order on its line', () => {
    const result = reader.read('X?\nA. 1\nB. 2\nD. 3\nĐáp án: A');
    expect(result.errors).toEqual([
      expect.objectContaining({ question: 1, line: 4, field: 'options' }),
    ]);
    expect(result.errors[0]?.message).toContain('sau B phải là C');
  });

  it('takes the letter of an answer copied with a full stop or with its text', () => {
    const result = reader.read(
      [
        'X?\nA. 1\nB. 2\nĐáp án: B. 2',
        'Y?\nA. 1\nB. 2\nĐáp án: A.',
        'Z?\nA. 1\nB. 2\nC. 3\nĐáp án: A, C.',
      ].join('\n\n'),
    );
    expect(result.errors).toEqual([]);
    expect(result.questions.map((q) => (q.draft as { correct: unknown }).correct)).toEqual([
      'b',
      'a',
      ['a', 'c'],
    ]);
  });

  it('refuses points written in other number forms', () => {
    const result = reader.read(
      'X?\nA. 1\nB. 2\nĐáp án: A\nĐiểm: 0x10\n\nY?\nA. 1\nB. 2\nĐáp án: A\nĐiểm: 1e2',
    );
    expect(result.errors.map((e) => [e.question, e.line, e.field])).toEqual([
      [1, 5, 'points'],
      [2, 11, 'points'],
    ]);
  });

  it('starts the stem on the next line when the number stands alone', () => {
    const result = reader.read('Câu 1.\nX?\nA. 1\nB. 2\nĐáp án: A');
    expect(result.errors).toEqual([]);
    expect(result.questions[0]?.draft.stem).toBe('X?');
  });
});
