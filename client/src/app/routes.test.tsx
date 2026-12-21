import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, DEFAULT_CONFIG, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';
import { createRoutes } from './routes';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem('theme');
  document.documentElement.classList.remove('dark');
});

const EMPTY_USER_LIST = { items: [], total: 0, page: 1, pageSize: 20 };

/** What the API answers for each kind of visitor. */
const AS = {
  guest: {},
  learner: { 'GET /api/me': makeMe() },
  teacher: { 'GET /api/me': makeMe({ role: 'nguoi_day', name: 'Đào Minh Tuấn' }) },
  admin: {
    'GET /api/me': makeMe({ role: 'quan_tri', name: 'Quản trị viên' }),
    'GET /api/admin/users': EMPTY_USER_LIST,
  },
} as const;
type Visitor = keyof typeof AS;

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });

/** Every path of section 10.4 with the page title it must show, and who may open it. */
const SCREEN_PATHS: [path: string, title: string, visitor: Visitor][] = [
  ['/dang-nhap', 'Đăng nhập', 'guest'],
  ['/dang-ky', 'Đăng ký', 'guest'],
  ['/quen-mat-khau', 'Quên mật khẩu', 'guest'],
  ['/dong-y/token-mau', 'Xác nhận của phụ huynh', 'guest'],
  ['/tai-khoan', 'Tài khoản', 'learner'],
  ['/lich-thi', 'Lịch thi', 'learner'],
  ['/lop', 'Lớp của tôi', 'learner'],
  ['/ca-thi/ca1/chuan-bi', 'Chuẩn bị vào thi', 'learner'],
  ['/lam-bai/bai1', 'Làm bài', 'learner'],
  ['/ket-qua', 'Kết quả', 'learner'],
  ['/ket-qua/bai1', 'Kết quả và xem lại', 'learner'],
  ['/gv', 'Tổng quan', 'teacher'],
  ['/gv/lop', 'Lớp học', 'teacher'],
  ['/gv/lop/lop1', 'Chi tiết lớp', 'teacher'],
  ['/gv/cau-hoi', 'Ngân hàng câu hỏi', 'teacher'],
  ['/gv/nhap-de', 'Nhập đề', 'teacher'],
  ['/gv/nhap-de/nhap1', 'Xem trước bản nháp', 'teacher'],
  ['/gv/tro-ly-ai', 'Trợ lý AI', 'teacher'],
  ['/gv/de-thi', 'Đề thi', 'teacher'],
  ['/gv/de-thi/de1', 'Soạn đề thi', 'teacher'],
  ['/gv/ca-thi', 'Ca thi', 'teacher'],
  ['/gv/ca-thi/moi', 'Lên lịch ca thi', 'teacher'],
  ['/gv/ca-thi/ca1/sua', 'Sửa lịch ca thi', 'teacher'],
  ['/gv/ca-thi/ca1/giam-sat', 'Giám sát trực tiếp', 'teacher'],
  ['/gv/ca-thi/ca1/ket-qua', 'Kết quả ca thi', 'teacher'],
  ['/gv/bao-cao', 'Báo cáo', 'teacher'],
  ['/qt/nguoi-dung', 'Người dùng', 'admin'],
  ['/qt/hoc-vu', 'Học vụ', 'admin'],
  ['/qt/he-thong', 'Hệ thống', 'admin'],
];

describe('router', () => {
  it.each(SCREEN_PATHS)('%s shows the page "%s" to a %s', async (path, title, visitor) => {
    mockApi(AS[visitor]);
    renderApp(path);
    expect(await heading(title)).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Chuyển sang giao diện tối' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe(`${title} · Quizz AI`));
  });

  it('keeps the chosen theme when switching layouts and saves both choices', async () => {
    mockApi();
    renderApp('/unknown');
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang giao diện tối' }));
    expect(localStorage.getItem('theme')).toBe('dark');
    fireEvent.click(screen.getByRole('link', { name: 'Về trang chủ' }));
    await heading('Đăng nhập');
    expect(document.documentElement).toHaveClass('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang giao diện sáng' }));
    expect(document.documentElement).not.toHaveClass('dark');
    expect(localStorage.getItem('theme')).toBe('light');
  });

  it('offers sign-in directly on the branded home page', async () => {
    mockApi();
    renderApp('/');
    expect(await heading('Đăng nhập')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Quizz AI' })).toHaveAttribute('href', '/');
    expect(screen.getByLabelText('Mật khẩu')).toBeInTheDocument();
    expect(document.title).toBe('Quizz AI');
  });

  it('shows a not-found page with a way back for unknown paths', async () => {
    mockApi();
    renderApp('/khong-co-trang-nay');
    expect(await heading('Không tìm thấy trang')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang chủ' })).toHaveAttribute('href', '/');
  });

  it('keeps the product brand in the tab title', async () => {
    mockApi({ 'GET /api/config': { ...DEFAULT_CONFIG, systemName: 'Thi thử THPT' } });
    renderApp('/dang-nhap');
    await waitFor(() => expect(document.title).toBe('Đăng nhập · Quizz AI'));
  });
});

describe('access by sign-in state and role (US-09)', () => {
  it.each(['/lich-thi', '/tai-khoan', '/lam-bai/bai1', '/gv/lop', '/qt/nguoi-dung'])(
    'sends a visitor from %s to the sign-in page and remembers the destination',
    async (path) => {
      mockApi(AS.guest);
      const { router } = renderApp(path);
      expect(await heading('Đăng nhập')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/dang-nhap');
      expect(new URLSearchParams(router.state.location.search).get('next')).toBe(path);
    },
  );

  it.each([
    ['learner', '/gv', '/lich-thi'],
    ['learner', '/gv/tro-ly-ai', '/lich-thi'],
    ['learner', '/qt/nguoi-dung', '/lich-thi'],
    ['teacher', '/qt/nguoi-dung', '/gv'],
    ['teacher', '/lich-thi', '/gv'],
    ['teacher', '/lam-bai/bai1', '/gv'],
  ] as const)('tells a %s that %s is not for them', async (visitor, path, home) => {
    mockApi(AS[visitor]);
    renderApp(path);
    expect(await heading('Bạn không có quyền xem trang này')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang của tôi' })).toHaveAttribute('href', home);
  });

  it.each([
    ['learner', '/lich-thi'],
    ['teacher', '/gv'],
    ['admin', '/qt/nguoi-dung'],
  ] as const)('takes a signed-in %s from the sign-in page to %s', async (visitor, home) => {
    mockApi(AS[visitor]);
    const { router } = renderApp('/dang-nhap');
    await waitFor(() => expect(router.state.location.pathname).toBe(home));
  });

  it('takes a signed-in user from the landing page to their own start page', async () => {
    mockApi(AS.teacher);
    const { router } = renderApp('/');
    await waitFor(() => expect(router.state.location.pathname).toBe('/gv'));
  });

  it('lets administrators use the teacher screens as well', async () => {
    mockApi(AS.admin);
    renderApp('/gv/lop');
    expect(await heading('Lớp học')).toBeInTheDocument();
  });

  it('offers a retry when the session cannot be loaded', async () => {
    const api = mockApi({
      'GET /api/me': apiError(503, 'INTERNAL_ERROR', 'Máy chủ đang gặp sự cố.'),
    });
    renderApp('/lich-thi');
    const retry = await screen.findByRole('button', { name: 'Thử lại' });

    api.reply('GET /api/me', makeMe());
    retry.click();

    expect(await heading('Lịch thi')).toBeInTheDocument();
  });
});

describe('birth date at a high school (US-11)', () => {
  const HIGH_SCHOOL = { ...DEFAULT_CONFIG, schoolType: 'pho_thong' as const };

  it('makes a learner without a birth date complete the profile first', async () => {
    mockApi({ 'GET /api/config': HIGH_SCHOOL, 'GET /api/me': makeMe({ needsBirthDate: true }) });
    const { router } = renderApp('/lich-thi');
    expect(await heading('Hoàn tất hồ sơ')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/hoan-tat-ho-so');
  });

  it('does not keep anyone on that page once the profile is complete', async () => {
    mockApi({ 'GET /api/config': HIGH_SCHOOL, 'GET /api/me': makeMe({ birthDate: '2011-05-20' }) });
    const { router } = renderApp('/hoan-tat-ho-so');
    await waitFor(() => expect(router.state.location.pathname).toBe('/lich-thi'));
  });
});

describe('quick sign-in for development (US-11)', () => {
  function renderRoutes(dev: boolean) {
    mockApi({ 'GET /api/config': { ...DEFAULT_CONFIG, devLogin: dev } });
    const router = createMemoryRouter(createRoutes({ dev }), {
      initialEntries: ['/dev/dang-nhap-nhanh'],
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  }

  it('exists in a development build', async () => {
    renderRoutes(true);
    expect(await heading('Đăng nhập nhanh')).toBeInTheDocument();
  });

  it('does not exist in a production build', async () => {
    renderRoutes(false);
    expect(await heading('Không tìm thấy trang')).toBeInTheDocument();
  });
});

describe('layouts', () => {
  const navNames = async () => {
    const nav = await screen.findByRole('navigation', { name: 'Điều hướng chính' });
    return {
      nav,
      names: within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    };
  };

  it('gives teachers the seven navigation entries of section 10.3 and no admin entries', async () => {
    mockApi(AS.teacher);
    renderApp('/gv');
    const { nav, names } = await navNames();
    expect(names).toEqual([
      'Trang chủ',
      'Lớp học',
      'Ngân hàng câu hỏi',
      'Trợ lý AI',
      'Đề thi',
      'Ca thi',
      'Báo cáo',
    ]);
    expect(within(nav).getByRole('link', { name: 'Trang chủ' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('opens the assistant from the mobile menu and closes the drawer', async () => {
    mockApi(AS.teacher);
    renderApp('/gv');
    fireEvent.click(await screen.findByRole('button', { name: 'Mở menu điều hướng' }));
    const drawer = await screen.findByRole('dialog');
    fireEvent.click(within(drawer).getByRole('link', { name: 'Trợ lý AI' }));
    expect(await heading('Trợ lý AI')).toBeInTheDocument();
    expect(drawer).not.toBeInTheDocument();
  });

  it('adds Người dùng, Học vụ and Hệ thống for administrators, on teacher screens too', async () => {
    mockApi(AS.admin);
    renderApp('/gv');
    const { names } = await navNames();
    expect(names.slice(-3)).toEqual(['Người dùng', 'Học vụ', 'Hệ thống']);
    expect(names).toContain('Trợ lý AI');
    expect(names).toHaveLength(10);
  });

  it('shows where a nested staff page sits with a breadcrumb', async () => {
    mockApi(AS.teacher);
    renderApp('/gv/ca-thi/ca1/giam-sat');
    const breadcrumb = await screen.findByRole('navigation', { name: 'Đường dẫn' });
    expect(within(breadcrumb).getByRole('link', { name: 'Ca thi' })).toHaveAttribute(
      'href',
      '/gv/ca-thi',
    );
    expect(within(breadcrumb).getByText('Giám sát trực tiếp')).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('gives learners the four tabs Lịch thi, Lớp, Kết quả, Tài khoản', async () => {
    mockApi(AS.learner);
    renderApp('/lich-thi');
    expect((await navNames()).names).toEqual(['Lịch thi', 'Lớp', 'Kết quả', 'Tài khoản']);
  });

  it('shows the account page inside the shell of the role', async () => {
    mockApi(AS.learner);
    renderApp('/tai-khoan');
    expect((await navNames()).names).toEqual(['Lịch thi', 'Lớp', 'Kết quả', 'Tài khoản']);
  });

  it('shows the account page of a teacher inside the staff shell', async () => {
    mockApi(AS.teacher);
    renderApp('/tai-khoan');
    expect((await navNames()).names).toContain('Ngân hàng câu hỏi');
  });

  it('hides every navigation in exam mode', async () => {
    mockApi(AS.learner);
    renderApp('/lam-bai/bai1');
    await heading('Làm bài');
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
