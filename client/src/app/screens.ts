/**
 * Every screen of the product with its URL (docs/ui.md, section 10.4).
 * The router is generated from this table; a screen without its own component yet is shown
 * as a titled placeholder that names the increment which will build it.
 */
/**
 * Who may open a screen and in which shell it is shown:
 * - guest: signed-out visitors only (signing in, signing up);
 * - public: anyone, signed in or not;
 * - onboarding: signed in, before the profile is complete;
 * - account: any signed-in user, inside the shell of their role;
 * - learner, exam: learners; teacher: teachers and administrators; admin: administrators.
 */
export type ScreenArea =
  'guest' | 'public' | 'onboarding' | 'account' | 'learner' | 'exam' | 'teacher' | 'admin';

export interface ScreenDef {
  /** Screen code used in the specification (C1, H3, G8...). */
  code?: string;
  path: string;
  title: string;
  area: ScreenArea;
  /** The increment ("Bản") that implements the real screen. */
  increment: number;
}

export const SCREENS: readonly ScreenDef[] = [
  // Shared
  { code: 'C1', path: '/', title: 'Quizz AI', area: 'guest', increment: 1 },
  { code: 'C1', path: '/dang-nhap', title: 'Đăng nhập', area: 'guest', increment: 1 },
  { code: 'C1', path: '/dang-ky', title: 'Đăng ký', area: 'guest', increment: 1 },
  { code: 'C1', path: '/quen-mat-khau', title: 'Quên mật khẩu', area: 'guest', increment: 1 },
  { path: '/dong-y/:token', title: 'Xác nhận của phụ huynh', area: 'public', increment: 5 },
  // First sign-in at a high school: the birth date is asked before anything else (section 8.1).
  { path: '/hoan-tat-ho-so', title: 'Hoàn tất hồ sơ', area: 'onboarding', increment: 1 },
  { code: 'C2', path: '/tai-khoan', title: 'Tài khoản', area: 'account', increment: 1 },

  // Learner
  { code: 'H1', path: '/lich-thi', title: 'Lịch thi', area: 'learner', increment: 3 },
  { code: 'H2', path: '/lop', title: 'Lớp của tôi', area: 'learner', increment: 2 },
  {
    code: 'H3',
    path: '/ca-thi/:id/chuan-bi',
    title: 'Chuẩn bị vào thi',
    area: 'learner',
    increment: 3,
  },
  { code: 'H4', path: '/lam-bai/:attemptId', title: 'Làm bài', area: 'exam', increment: 3 },
  { code: 'H5', path: '/ket-qua', title: 'Kết quả', area: 'learner', increment: 3 },
  {
    code: 'H5',
    path: '/ket-qua/:attemptId',
    title: 'Kết quả và xem lại',
    area: 'learner',
    increment: 3,
  },

  // Teacher
  { code: 'G1', path: '/gv', title: 'Tổng quan', area: 'teacher', increment: 7 },
  { code: 'G2', path: '/gv/lop', title: 'Lớp học', area: 'teacher', increment: 2 },
  { code: 'G2', path: '/gv/lop/:id', title: 'Chi tiết lớp', area: 'teacher', increment: 2 },
  { code: 'G3', path: '/gv/cau-hoi', title: 'Ngân hàng câu hỏi', area: 'teacher', increment: 2 },
  { code: 'G4', path: '/gv/nhap-de', title: 'Nhập đề', area: 'teacher', increment: 6 },
  {
    code: 'G4',
    path: '/gv/nhap-de/:draftId',
    title: 'Xem trước bản nháp',
    area: 'teacher',
    increment: 6,
  },
  { code: 'G5', path: '/gv/tro-ly-ai', title: 'Trợ lý AI', area: 'teacher', increment: 6 },
  { code: 'G6', path: '/gv/de-thi', title: 'Đề thi', area: 'teacher', increment: 2 },
  { code: 'G6', path: '/gv/de-thi/:id', title: 'Soạn đề thi', area: 'teacher', increment: 2 },
  { path: '/gv/ca-thi', title: 'Ca thi', area: 'teacher', increment: 3 },
  { code: 'G7', path: '/gv/ca-thi/moi', title: 'Lên lịch ca thi', area: 'teacher', increment: 3 },
  {
    code: 'G7',
    path: '/gv/ca-thi/:id/sua',
    title: 'Sửa lịch ca thi',
    area: 'teacher',
    increment: 3,
  },
  {
    code: 'G8',
    path: '/gv/ca-thi/:id/giam-sat',
    title: 'Giám sát trực tiếp',
    area: 'teacher',
    increment: 4,
  },
  {
    code: 'G9',
    path: '/gv/ca-thi/:id/ket-qua',
    title: 'Kết quả ca thi',
    area: 'teacher',
    increment: 7,
  },
  { code: 'G9', path: '/gv/bao-cao', title: 'Báo cáo', area: 'teacher', increment: 7 },

  // Administrator
  { code: 'Q1', path: '/qt/nguoi-dung', title: 'Người dùng', area: 'admin', increment: 1 },
  { code: 'Q2', path: '/qt/hoc-vu', title: 'Học vụ', area: 'admin', increment: 2 },
  { code: 'Q3', path: '/qt/he-thong', title: 'Hệ thống', area: 'admin', increment: 7 },
];

/** Roots of the staff areas; they never appear as a breadcrumb parent. */
const AREA_ROOTS = new Set(['/gv', '/qt']);

/**
 * The screen one level up, found by path: `/gv/ca-thi/:id/giam-sat` sits under `/gv/ca-thi`.
 */
export function findParentScreen(screen: ScreenDef): ScreenDef | undefined {
  return SCREENS.filter(
    (candidate) =>
      candidate.path !== screen.path &&
      !AREA_ROOTS.has(candidate.path) &&
      screen.path.startsWith(`${candidate.path}/`),
  ).sort((a, b) => b.path.length - a.path.length)[0];
}
