/**
 * The sample question bank of section 6.3: about forty questions on software engineering, of
 * the four kinds, for the university data set. Every draft passes `questionDraftSchema`.
 */
import type { QuestionDraft } from '@app/shared';

type Difficulty = 'de' | 'trung_binh' | 'kho';
const letters = 'abcdefghij';
const options = (texts: string[]) => texts.map((text, i) => ({ id: letters[i]!, text }));

const single = (
  stem: string,
  texts: string[],
  correct: number,
  chapter: string,
  difficulty: Difficulty = 'de',
): QuestionDraft => ({
  type: 'mot_dap_an',
  stem,
  options: options(texts),
  correct: letters[correct]!,
  points: 1,
  chapter,
  difficulty,
});

const multiple = (
  stem: string,
  texts: string[],
  correct: number[],
  chapter: string,
  difficulty: Difficulty = 'trung_binh',
): QuestionDraft => ({
  type: 'nhieu_dap_an',
  stem,
  options: options(texts),
  correct: correct.map((i) => letters[i]!),
  partialCredit: true,
  points: 1,
  chapter,
  difficulty,
});

const ordering = (
  stem: string,
  inOrder: string[],
  chapter: string,
  difficulty: Difficulty = 'trung_binh',
): QuestionDraft => ({
  type: 'keo_tha',
  mode: 'sap_xep',
  stem,
  items: options(inOrder),
  correctOrder: inOrder.map((_, i) => letters[i]!),
  points: 1,
  chapter,
  difficulty,
});

/** `answers[n]` is the card of blank `[[n+1]]`; `extra` are distractor cards. */
const blanks = (
  stem: string,
  answers: string[],
  extra: string[],
  chapter: string,
  difficulty: Difficulty = 'trung_binh',
): QuestionDraft => ({
  type: 'keo_tha',
  mode: 'dien_cho_trong',
  stem,
  items: options([...answers, ...extra]),
  correct: Object.fromEntries(answers.map((_, i) => [String(i + 1), letters[i]!])),
  points: 1,
  chapter,
  difficulty,
});

const matching = (
  stem: string,
  pairs: [string, string][],
  extra: string[],
  chapter: string,
  difficulty: Difficulty = 'trung_binh',
): QuestionDraft => ({
  type: 'noi_cap',
  stem,
  left: options(pairs.map(([left]) => left)),
  right: options([...pairs.map(([, right]) => right), ...extra]),
  correct: Object.fromEntries(pairs.map((_, i) => [letters[i]!, letters[i]!])),
  points: 1,
  chapter,
  difficulty,
});

const C1 = 'Chương 1';
const C2 = 'Chương 2';
const C3 = 'Chương 3';
const C4 = 'Chương 4';
const C5 = 'Chương 5';
const C6 = 'Chương 6';

export const SAMPLE_QUESTIONS: QuestionDraft[] = [
  // Chương 1 – Tổng quan
  single(
    'Công nghệ phần mềm quan tâm chủ yếu đến điều gì?',
    [
      'Phát triển phần mềm một cách có hệ thống, đúng hạn và đạt chất lượng',
      'Chỉ việc viết mã nguồn',
      'Thiết kế phần cứng máy tính',
      'Lắp đặt mạng máy tính',
    ],
    0,
    C1,
  ),
  single(
    'Đặc điểm nào sau đây KHÔNG phải của phần mềm?',
    [
      'Không bị hao mòn theo thời gian',
      'Được phát triển, không được sản xuất',
      'Bị mài mòn vật lý',
      'Có thể thay đổi sau khi phát hành',
    ],
    2,
    C1,
  ),
  multiple(
    'Những thuộc tính nào là thuộc tính chất lượng của phần mềm tốt?',
    ['Dễ bảo trì', 'Tin cậy', 'Hiệu quả', 'Có nhiều dòng mã'],
    [0, 1, 2],
    C1,
  ),
  matching(
    'Nối mỗi thuật ngữ với ý nghĩa của nó.',
    [
      ['SRS', 'Đặc tả yêu cầu phần mềm'],
      ['UML', 'Ngôn ngữ mô hình hóa thống nhất'],
      ['CI', 'Tích hợp liên tục'],
    ],
    ['Kiểm thử chấp nhận'],
    C1,
  ),
  single(
    '"Khủng hoảng phần mềm" nói về hiện tượng nào?',
    [
      'Dự án phần mềm thường trễ hạn, vượt ngân sách và kém chất lượng',
      'Giá máy tính tăng cao',
      'Thiếu ngôn ngữ lập trình',
      'Phần mềm chạy quá nhanh',
    ],
    0,
    C1,
    'trung_binh',
  ),

  // Chương 2 – Quy trình phần mềm
  single(
    'Mô hình quy trình nào chia hệ thống thành nhiều bản tăng trưởng, mỗi bản bổ sung thêm chức năng?',
    ['Mô hình thác nước', 'Mô hình phát triển tăng dần', 'Mô hình chữ V', 'Mô hình mã và sửa'],
    1,
    C2,
  ),
  ordering(
    'Sắp xếp các giai đoạn của mô hình thác nước theo đúng thứ tự.',
    ['Phân tích yêu cầu', 'Thiết kế', 'Cài đặt', 'Kiểm thử', 'Bảo trì'],
    C2,
    'de',
  ),
  single(
    'Mô hình xoắn ốc của Boehm nhấn mạnh hoạt động nào ở mỗi vòng lặp?',
    ['Phân tích rủi ro', 'Viết tài liệu người dùng', 'Tối ưu mã', 'Đào tạo nhân viên'],
    0,
    C2,
    'trung_binh',
  ),
  multiple(
    'Những phát biểu nào đúng về mô hình thác nước?',
    [
      'Các giai đoạn nối tiếp nhau',
      'Khó đáp ứng khi yêu cầu thay đổi',
      'Khách hàng thấy sản phẩm chạy được từ rất sớm',
      'Phù hợp khi yêu cầu đã rõ và ổn định',
    ],
    [0, 1, 3],
    C2,
  ),
  single(
    'Mô hình chữ V gắn mỗi giai đoạn phát triển với điều gì?',
    [
      'Một mức kiểm thử tương ứng',
      'Một ngôn ngữ lập trình',
      'Một nhóm khách hàng',
      'Một bản phát hành',
    ],
    0,
    C2,
    'trung_binh',
  ),
  blanks(
    'Trong Scrum, [[1]] quản lý product backlog, còn [[2]] giúp nhóm gỡ vướng mắc.',
    ['Product Owner', 'Scrum Master'],
    ['Trưởng phòng', 'Kiểm thử viên'],
    C2,
  ),
  single(
    'Trong Scrum, một sprint thường kéo dài bao lâu?',
    ['1 đến 4 tuần', '1 ngày', '6 tháng', '1 năm'],
    0,
    C2,
  ),
  ordering(
    'Sắp xếp các sự kiện trong một sprint của Scrum theo thứ tự diễn ra.',
    ['Sprint Planning', 'Daily Scrum', 'Sprint Review', 'Sprint Retrospective'],
    C2,
  ),

  // Chương 3 – Kỹ nghệ yêu cầu
  multiple(
    'Những hoạt động nào thuộc giai đoạn kỹ nghệ yêu cầu?',
    ['Phỏng vấn người dùng', 'Viết kiểm thử đơn vị', 'Thẩm định yêu cầu', 'Triển khai lên máy chủ'],
    [0, 2],
    C3,
  ),
  single(
    '"Hệ thống phải phản hồi trong vòng 2 giây" là loại yêu cầu nào?',
    ['Yêu cầu phi chức năng', 'Yêu cầu chức năng', 'Ràng buộc nghiệp vụ', 'Yêu cầu miền'],
    0,
    C3,
  ),
  single(
    'User story thường được viết theo mẫu nào?',
    [
      'Là <vai trò>, tôi muốn <mong muốn> để <lợi ích>',
      'Nếu <điều kiện> thì <hành động>',
      'Bước 1, bước 2, bước 3',
      'Đầu vào – xử lý – đầu ra',
    ],
    0,
    C3,
  ),
  matching(
    'Nối mỗi kỹ thuật thu thập yêu cầu với mô tả phù hợp.',
    [
      ['Phỏng vấn', 'Hỏi trực tiếp các bên liên quan'],
      ['Quan sát', 'Theo dõi người dùng làm việc thực tế'],
      ['Bản mẫu', 'Dựng nhanh giao diện để lấy phản hồi'],
    ],
    ['Kiểm thử hồi quy'],
    C3,
  ),
  multiple(
    'Một yêu cầu tốt cần có những tính chất nào?',
    ['Kiểm chứng được', 'Rõ ràng, không mơ hồ', 'Nhất quán', 'Càng dài càng tốt'],
    [0, 1, 2],
    C3,
  ),
  blanks(
    'Tiêu chí chấp nhận thường viết theo dạng Cho [[1]], Khi [[2]], Thì [[3]].',
    ['bối cảnh', 'hành động', 'kết quả mong đợi'],
    ['ngôn ngữ lập trình'],
    C3,
    'de',
  ),
  single(
    'Biểu đồ nào của UML mô tả tương tác giữa tác nhân và hệ thống ở mức chức năng?',
    ['Biểu đồ use case', 'Biểu đồ lớp', 'Biểu đồ triển khai', 'Biểu đồ thành phần'],
    0,
    C3,
  ),

  // Chương 4 – Thiết kế
  single(
    'Mẫu thiết kế nào cho phép thay đổi thuật toán khi chạy bằng cách đóng gói từng thuật toán thành một lớp?',
    ['Strategy', 'Singleton', 'Observer', 'Adapter'],
    0,
    C4,
    'trung_binh',
  ),
  matching(
    'Nối mỗi mẫu thiết kế với mục đích của nó.',
    [
      ['Adapter', 'Chuyển giao diện của một lớp sang giao diện khác'],
      ['Observer', 'Báo cho các đối tượng phụ thuộc khi trạng thái đổi'],
      ['Factory', 'Tạo đối tượng mà không chỉ rõ lớp cụ thể'],
      ['Repository', 'Tách truy cập dữ liệu khỏi nghiệp vụ'],
    ],
    ['Tăng tốc độ biên dịch'],
    C4,
    'kho',
  ),
  multiple(
    'Những nguyên tắc nào thuộc SOLID?',
    ['Single responsibility', 'Open/closed', 'Dependency inversion', 'Write everything twice'],
    [0, 1, 2],
    C4,
  ),
  single(
    'Thiết kế tốt hướng tới điều gì giữa các module?',
    [
      'Gắn kết cao, ghép nối thấp',
      'Gắn kết thấp, ghép nối cao',
      'Gắn kết thấp, ghép nối thấp',
      'Gắn kết cao, ghép nối cao',
    ],
    0,
    C4,
  ),
  blanks(
    'Trong kiến trúc phân tầng của đồ án, yêu cầu đi từ [[1]] sang [[2]] rồi tới [[3]].',
    ['route', 'service', 'repository'],
    ['trình duyệt'],
    C4,
  ),
  single(
    'Biểu đồ nào thể hiện thứ tự thông điệp trao đổi giữa các đối tượng theo thời gian?',
    ['Biểu đồ tuần tự', 'Biểu đồ lớp', 'Biểu đồ use case', 'Biểu đồ gói'],
    0,
    C4,
  ),
  ordering(
    'Sắp xếp các mức trừu tượng của thiết kế từ cao xuống thấp.',
    ['Kiến trúc hệ thống', 'Thiết kế module', 'Thiết kế lớp', 'Thiết kế thuật toán'],
    C4,
    'kho',
  ),

  // Chương 5 – Kiểm thử
  single(
    'Kiểm thử hộp trắng dựa vào điều gì để thiết kế ca kiểm thử?',
    ['Cấu trúc bên trong của mã', 'Chỉ đặc tả chức năng', 'Ý kiến người dùng', 'Giao diện đồ họa'],
    0,
    C5,
  ),
  ordering(
    'Sắp xếp các mức kiểm thử theo thứ tự thường thực hiện.',
    ['Kiểm thử đơn vị', 'Kiểm thử tích hợp', 'Kiểm thử hệ thống', 'Kiểm thử chấp nhận'],
    C5,
    'de',
  ),
  multiple(
    'Những kỹ thuật nào thuộc kiểm thử hộp đen?',
    ['Phân vùng tương đương', 'Phân tích giá trị biên', 'Bao phủ nhánh', 'Bảng quyết định'],
    [0, 1, 3],
    C5,
    'kho',
  ),
  single(
    'Kiểm thử hồi quy nhằm mục đích gì?',
    [
      'Bảo đảm thay đổi mới không làm hỏng chức năng cũ',
      'Đo tốc độ mạng',
      'Kiểm tra giao diện trên điện thoại',
      'Tìm lỗi chính tả trong tài liệu',
    ],
    0,
    C5,
  ),
  blanks(
    'Trong TDD, ta viết [[1]] trước, chạy thấy [[2]], rồi viết mã cho tới khi [[3]].',
    ['test', 'thất bại', 'test qua'],
    ['tài liệu'],
    C5,
    'trung_binh',
  ),
  single(
    'Với ô nhập tuổi hợp lệ từ 18 đến 60, bộ giá trị nào thể hiện phân tích giá trị biên?',
    ['17, 18, 60, 61', '20, 30, 40', '0, 100', '18 và 60 chỉ một lần'],
    0,
    C5,
    'kho',
  ),
  matching(
    'Nối mỗi loại kiểm thử với người thường thực hiện.',
    [
      ['Kiểm thử đơn vị', 'Lập trình viên'],
      ['Kiểm thử chấp nhận', 'Khách hàng hoặc người dùng'],
    ],
    ['Nhà cung cấp phần cứng'],
    C5,
    'de',
  ),

  // Chương 6 – Quản lý dự án và bảo trì
  single(
    'Story point trong Scrum dùng để ước lượng điều gì?',
    ['Độ lớn tương đối của công việc', 'Số giờ làm chính xác', 'Số dòng mã', 'Số lỗi tìm được'],
    0,
    C6,
  ),
  multiple(
    'Những loại bảo trì phần mềm nào sau đây là đúng?',
    ['Bảo trì sửa lỗi', 'Bảo trì thích nghi', 'Bảo trì hoàn thiện', 'Bảo trì phần cứng'],
    [0, 1, 2],
    C6,
  ),
  single(
    'Git dùng để làm gì trong dự án phần mềm?',
    ['Quản lý phiên bản mã nguồn', 'Thiết kế giao diện', 'Quản lý cơ sở dữ liệu', 'Gửi email'],
    0,
    C6,
  ),
  blanks(
    'Conventional Commits dùng tiền tố [[1]] cho tính năng mới và [[2]] cho sửa lỗi.',
    ['feat', 'fix'],
    ['init', 'done'],
    C6,
    'de',
  ),
  single(
    'Biểu đồ burndown cho biết điều gì?',
    [
      'Lượng công việc còn lại theo thời gian',
      'Số thành viên của nhóm',
      'Chi phí phần cứng',
      'Số người dùng hệ thống',
    ],
    0,
    C6,
  ),
  multiple(
    'Những rủi ro nào thường gặp trong dự án phần mềm?',
    [
      'Yêu cầu thay đổi liên tục',
      'Ước lượng sai thời gian',
      'Nhân sự nghỉ việc',
      'Trái đất ngừng quay',
    ],
    [0, 1, 2],
    C6,
  ),
];
