import { GUIDE_SHEET, QUESTION_COLUMNS, QUESTION_SHEET } from '@app/shared';
import ExcelJS from 'exceljs';

/** One example of each kind of question (section 8.11), in the order of QUESTION_COLUMNS. */
const EXAMPLES: (string | number | null)[][] = [
  [
    'mot_dap_an',
    'Mô hình quy trình nào chia hệ thống thành nhiều bản tăng trưởng?',
    'Mô hình thác nước | Mô hình phát triển tăng dần | Mô hình chữ V | Tất cả các đáp án trên',
    'B',
    1,
    'Chương 2',
    'de',
    'D',
  ],
  [
    'nhieu_dap_an',
    'Những hoạt động nào thuộc giai đoạn kỹ nghệ yêu cầu?',
    'Phỏng vấn người dùng | Viết kiểm thử đơn vị | Thẩm định yêu cầu | Triển khai lên máy chủ',
    'A, C',
    2,
    'Chương 3',
    'trung_binh',
    null,
  ],
  [
    'keo_tha_dien',
    'Trong Scrum, [[1]] quản lý product backlog, còn [[2]] giúp nhóm gỡ vướng mắc.',
    'Product Owner | Trưởng phòng | Scrum Master',
    '1=1; 2=3',
    1,
    'Chương 4',
    'trung_binh',
    null,
  ],
  [
    'keo_tha_sap_xep',
    'Sắp xếp các giai đoạn của mô hình thác nước theo đúng thứ tự.',
    'Phân tích yêu cầu | Thiết kế | Cài đặt | Kiểm thử | Bảo trì',
    null,
    1,
    'Chương 2',
    'de',
    null,
  ],
  [
    'noi_cap',
    'Nối mỗi thuật ngữ với ý nghĩa của nó.',
    'SRS => Đặc tả yêu cầu phần mềm | UML => Ngôn ngữ mô hình hóa thống nhất | CI => Tích hợp liên tục',
    null,
    1.5,
    'Chương 1',
    'kho',
    null,
  ],
];

/** What each column means, for the "Hướng dẫn" sheet. */
const GUIDE: [string, string][] = [
  [
    'loai',
    'mot_dap_an, nhieu_dap_an, keo_tha_dien (điền chỗ trống), keo_tha_sap_xep (sắp xếp) hoặc noi_cap (nối cặp).',
  ],
  ['noi_dung', 'Nội dung câu hỏi. Câu điền chỗ trống đánh dấu chỗ trống bằng [[1]], [[2]]…'],
  [
    'lua_chon',
    'Các lựa chọn cách nhau bằng " | ". Nối cặp: "Trái => Phải | Trái => Phải" (mỗi mục là một cặp đúng). Sắp xếp: liệt kê theo thứ tự đúng.',
  ],
  [
    'dap_an',
    'Một hoặc nhiều đáp án: chữ cái của lựa chọn, "B" hoặc "A, C". Điền chỗ trống: "1=2; 2=4" (chỗ trống = số thứ tự lựa chọn). Nối cặp, sắp xếp: để trống.',
  ],
  ['diem', 'Số dương, ví dụ 1 hoặc 0,5. Để trống là 1 điểm.'],
  ['chuong', 'Tùy chọn, ví dụ "Chương 2".'],
  ['do_kho', 'Tùy chọn: de, trung_binh hoặc kho.'],
  [
    'co_dinh',
    'Tùy chọn: chữ cái các lựa chọn giữ nguyên vị trí khi xáo trộn, ví dụ "D" cho "Tất cả các đáp án trên".',
  ],
];

/** The Excel template a teacher downloads from G4 (US-44). */
export class QuestionTemplate {
  async build(): Promise<Buffer> {
    const book = new ExcelJS.Workbook();
    const questions = book.addWorksheet(QUESTION_SHEET);
    questions.addRow([...QUESTION_COLUMNS]).font = { bold: true };
    EXAMPLES.forEach((example) => questions.addRow(example));
    questions.columns.forEach((column, index) => {
      column.width = [16, 60, 70, 14, 8, 12, 12, 10][index] ?? 12;
    });
    questions.views = [{ state: 'frozen', ySplit: 1 }];

    const guide = book.addWorksheet(GUIDE_SHEET);
    guide.addRow(['Cột', 'Cách ghi']).font = { bold: true };
    GUIDE.forEach((line) => guide.addRow(line));
    guide.addRow([]);
    guide.addRow([
      'Lưu ý',
      `Mỗi hàng của sheet "${QUESTION_SHEET}" là một câu; giữ nguyên hàng tiêu đề. Xóa các hàng ví dụ trước khi nhập đề thật.`,
    ]);
    guide.getColumn(1).width = 14;
    guide.getColumn(2).width = 110;
    guide.getColumn(2).alignment = { wrapText: true, vertical: 'top' };

    return Buffer.from(await book.xlsx.writeBuffer());
  }
}
