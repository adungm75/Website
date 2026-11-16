import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from './routes';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Every path of section 10.4 with the page title it must show. */
const SCREEN_PATHS: [path: string, title: string][] = [
  ['/dang-nhap', 'Đăng nhập'],
  ['/dang-ky', 'Đăng ký'],
  ['/quen-mat-khau', 'Quên mật khẩu'],
  ['/tai-khoan', 'Tài khoản'],
  ['/dong-y/token-mau', 'Xác nhận của phụ huynh'],
  ['/lich-thi', 'Lịch thi'],
  ['/lop', 'Lớp của tôi'],
  ['/ca-thi/ca1/chuan-bi', 'Chuẩn bị vào thi'],
  ['/lam-bai/bai1', 'Làm bài'],
  ['/ket-qua', 'Kết quả'],
  ['/ket-qua/bai1', 'Kết quả và xem lại'],
  ['/gv', 'Tổng quan'],
  ['/gv/lop', 'Lớp học'],
  ['/gv/lop/lop1', 'Chi tiết lớp'],
  ['/gv/cau-hoi', 'Ngân hàng câu hỏi'],
  ['/gv/nhap-de', 'Nhập đề'],
  ['/gv/nhap-de/nhap1', 'Xem trước bản nháp'],
  ['/gv/tro-ly-ai', 'Trợ lý AI'],
  ['/gv/de-thi', 'Đề thi'],
  ['/gv/de-thi/de1', 'Soạn đề thi'],
  ['/gv/ca-thi', 'Ca thi'],
  ['/gv/ca-thi/moi', 'Lên lịch ca thi'],
  ['/gv/ca-thi/ca1/sua', 'Sửa lịch ca thi'],
  ['/gv/ca-thi/ca1/giam-sat', 'Giám sát trực tiếp'],
  ['/gv/ca-thi/ca1/ket-qua', 'Kết quả ca thi'],
  ['/gv/bao-cao', 'Báo cáo'],
  ['/qt/nguoi-dung', 'Người dùng'],
  ['/qt/hoc-vu', 'Học vụ'],
  ['/qt/he-thong', 'Hệ thống'],
];

describe('router', () => {
  it.each(SCREEN_PATHS)('%s shows the page "%s"', (path, title) => {
    renderAt(path);
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(document.title).toBe(`${title} · Thi trắc nghiệm`);
  });

  it('shows the home page with the system name as text and a sign-in link', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ status: 'ok', database: 'ok' })),
    );
    renderAt('/');
    expect(screen.getByRole('heading', { level: 1, name: 'Thi trắc nghiệm' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute('href', '/dang-nhap');
    expect(await screen.findByText('Máy chủ hoạt động bình thường')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull(); // decision 15: no logo
  });

  it('offers a retry on the home page when the server cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    renderAt('/');
    expect(await screen.findByText('Không kết nối được tới máy chủ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
  });

  it('shows a not-found page with a way back for unknown paths', () => {
    renderAt('/khong-co-trang-nay');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Không tìm thấy trang' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang chủ' })).toHaveAttribute('href', '/');
  });
});

describe('layouts', () => {
  it('gives teachers the six navigation entries of section 10.3 and no admin entries', () => {
    renderAt('/gv');
    const nav = screen.getByRole('navigation', { name: 'Điều hướng chính' });
    const names = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(names).toEqual([
      'Trang chủ',
      'Lớp học',
      'Ngân hàng câu hỏi',
      'Đề thi',
      'Ca thi',
      'Báo cáo',
    ]);
    expect(within(nav).getByRole('link', { name: 'Trang chủ' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('adds Người dùng, Học vụ and Hệ thống for administrators', () => {
    renderAt('/qt/hoc-vu');
    const nav = screen.getByRole('navigation', { name: 'Điều hướng chính' });
    const names = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(names.slice(-3)).toEqual(['Người dùng', 'Học vụ', 'Hệ thống']);
    expect(names).toHaveLength(9);
    expect(within(nav).getByRole('link', { name: 'Học vụ' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows where a nested staff page sits with a breadcrumb', () => {
    renderAt('/gv/ca-thi/ca1/giam-sat');
    const breadcrumb = screen.getByRole('navigation', { name: 'Đường dẫn' });
    expect(within(breadcrumb).getByRole('link', { name: 'Ca thi' })).toHaveAttribute(
      'href',
      '/gv/ca-thi',
    );
    expect(within(breadcrumb).getByText('Giám sát trực tiếp')).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('gives learners the four tabs Lịch thi, Lớp, Kết quả, Tài khoản', () => {
    renderAt('/lich-thi');
    const nav = screen.getByRole('navigation', { name: 'Điều hướng chính' });
    const names = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(names).toEqual(['Lịch thi', 'Lớp', 'Kết quả', 'Tài khoản']);
  });

  it('hides every navigation in exam mode', () => {
    renderAt('/lam-bai/bai1');
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
