import type { AdminUser, AdminUserList } from '@app/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, DEFAULT_CONFIG, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ADMIN = makeMe({ id: 'admin', role: 'quan_tri', name: 'Quản trị viên' });

const user = (overrides: Partial<AdminUser>): AdminUser => ({
  id: 'u1',
  name: 'Nguyễn Văn An',
  email: 'an@example.com',
  phoneNumber: null,
  role: 'nguoi_hoc',
  code: '2310001',
  homeClass: '23KTMT2',
  createdAt: '2026-11-16T03:00:00.000Z',
  ...overrides,
});

const AN = user({});
const TUAN = user({
  id: 'u2',
  name: 'Đào Minh Tuấn',
  email: 'tuan@example.com',
  role: 'nguoi_day',
  code: null,
  homeClass: null,
});
const ROOT = user({
  id: 'admin',
  name: 'Quản trị viên',
  email: 'admin@demo.local',
  role: 'quan_tri',
  code: null,
  homeClass: null,
});

const list = (items: AdminUser[], total = items.length, page = 1): AdminUserList => ({
  items,
  total,
  page,
  pageSize: 20,
});

const row = async (name: string) => (await screen.findByText(name)).closest('li')!;

describe('users page (Q1, US-09)', () => {
  it('lists accounts with their role worded for the kind of school', async () => {
    mockApi({ 'GET /api/me': ADMIN, 'GET /api/admin/users': list([AN, TUAN, ROOT]) });
    renderApp('/qt/nguoi-dung');

    expect(within(await row('Nguyễn Văn An')).getByText('Sinh viên')).toBeInTheDocument();
    expect(
      within(await row('Nguyễn Văn An')).getByText(/an@example\.com · 2310001 · 23KTMT2/),
    ).toBeInTheDocument();
    expect(within(await row('Đào Minh Tuấn')).getByText('Giảng viên')).toBeInTheDocument();
    expect(screen.getByText(/3 tài khoản · Trang 1\/1/)).toBeInTheDocument();
  });

  it('grants the teacher role after a confirmation', async () => {
    const api = mockApi({
      'GET /api/me': ADMIN,
      'GET /api/admin/users': list([AN]),
      'PATCH /api/admin/users/u1/role': () => {
        api.reply('GET /api/admin/users', list([{ ...AN, role: 'nguoi_day' }]));
        return { ...AN, role: 'nguoi_day' };
      },
    });
    renderApp('/qt/nguoi-dung');
    const click = userEvent.setup();

    await click.click(
      within(await row('Nguyễn Văn An')).getByRole('button', { name: 'Cấp quyền giảng viên' }),
    );
    const dialog = await screen.findByRole('alertdialog', { name: 'Cấp quyền giảng viên?' });
    expect(dialog).toHaveTextContent('Nguyễn Văn An');
    expect(api.callsTo('PATCH /api/admin/users/u1/role')).toHaveLength(0); // not yet

    await click.click(within(dialog).getByRole('button', { name: 'Cấp quyền' }));

    await waitFor(() =>
      expect(api.callsTo('PATCH /api/admin/users/u1/role')[0]?.body).toEqual({ role: 'nguoi_day' }),
    );
    expect(
      await within(await row('Nguyễn Văn An')).findByRole('button', {
        name: 'Thu quyền giảng viên',
      }),
    ).toBeInTheDocument();
  });

  it('withdraws the teacher role', async () => {
    const api = mockApi({
      'GET /api/me': ADMIN,
      'GET /api/admin/users': list([TUAN]),
      'PATCH /api/admin/users/u2/role': { ...TUAN, role: 'nguoi_hoc' },
    });
    renderApp('/qt/nguoi-dung');
    const click = userEvent.setup();

    await click.click(
      within(await row('Đào Minh Tuấn')).getByRole('button', { name: 'Thu quyền giảng viên' }),
    );
    await click.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Thu quyền' }),
    );

    await waitFor(() =>
      expect(api.callsTo('PATCH /api/admin/users/u2/role')[0]?.body).toEqual({ role: 'nguoi_hoc' }),
    );
  });

  it('changes nothing when the confirmation is cancelled', async () => {
    const api = mockApi({ 'GET /api/me': ADMIN, 'GET /api/admin/users': list([AN]) });
    renderApp('/qt/nguoi-dung');
    const click = userEvent.setup();

    await click.click(
      within(await row('Nguyễn Văn An')).getByRole('button', { name: 'Cấp quyền giảng viên' }),
    );
    await click.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Hủy' }),
    );

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.calls.filter((call) => call.method === 'PATCH')).toHaveLength(0);
  });

  it('offers no role change for administrators', async () => {
    mockApi({ 'GET /api/me': ADMIN, 'GET /api/admin/users': list([ROOT]) });
    renderApp('/qt/nguoi-dung');
    const adminRow = (await screen.findByText(/admin@demo\.local/)).closest('li')!;
    expect(within(adminRow).queryByRole('button')).toBeNull();
  });

  it('says "giáo viên" at a high school', async () => {
    mockApi({
      'GET /api/config': { ...DEFAULT_CONFIG, schoolType: 'pho_thong' },
      'GET /api/me': ADMIN,
      'GET /api/admin/users': list([AN]),
    });
    renderApp('/qt/nguoi-dung');
    expect(
      within(await row('Nguyễn Văn An')).getByRole('button', { name: 'Cấp quyền giáo viên' }),
    ).toBeInTheDocument();
    expect(within(await row('Nguyễn Văn An')).getByText('Học sinh')).toBeInTheDocument();
  });

  it('shows why a role change failed', async () => {
    mockApi({
      'GET /api/me': ADMIN,
      'GET /api/admin/users': list([AN]),
      'PATCH /api/admin/users/u1/role': apiError(
        403,
        'FORBIDDEN',
        'Bạn không có quyền thực hiện việc này.',
      ),
    });
    renderApp('/qt/nguoi-dung');
    const click = userEvent.setup();
    await click.click(
      within(await row('Nguyễn Văn An')).getByRole('button', { name: 'Cấp quyền giảng viên' }),
    );
    await click.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cấp quyền' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Bạn không có quyền');
  });
});

describe('users page · search, filter, pages', () => {
  it('searches by text and filters by role, starting again from page 1', async () => {
    const api = mockApi({ 'GET /api/me': ADMIN, 'GET /api/admin/users': list([AN, TUAN]) });
    renderApp('/qt/nguoi-dung');
    const click = userEvent.setup();

    await click.type(
      await screen.findByLabelText('Tìm theo tên, email, số điện thoại hoặc mã'),
      'Văn An',
    );
    await click.click(screen.getByRole('button', { name: 'Tìm' }));
    await waitFor(() =>
      expect(api.callsTo('GET /api/admin/users').at(-1)!.path).toContain('q=V%C4%83n+An'),
    );

    await click.selectOptions(screen.getByLabelText('Vai trò'), 'nguoi_day');
    await waitFor(() => {
      const last = new URLSearchParams(
        api.callsTo('GET /api/admin/users').at(-1)!.path.split('?')[1],
      );
      expect(Object.fromEntries(last)).toEqual({
        q: 'Văn An',
        role: 'nguoi_day',
        page: '1',
        pageSize: '20',
      });
    });
  });

  it('moves between pages', async () => {
    const api = mockApi({
      'GET /api/me': ADMIN,
      'GET /api/admin/users': ({ path }) =>
        path.includes('page=2') ? list([TUAN], 21, 2) : list([AN], 21, 1),
    });
    renderApp('/qt/nguoi-dung');
    const click = userEvent.setup();

    expect(await screen.findByText(/21 tài khoản · Trang 1\/2/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trước' })).toBeDisabled();

    await click.click(screen.getByRole('button', { name: 'Sau' }));

    expect(await screen.findByText('Đào Minh Tuấn')).toBeInTheDocument();
    expect(screen.getByText(/Trang 2\/2/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sau' })).toBeDisabled();
    expect(api.callsTo('GET /api/admin/users').at(-1)!.path).toContain('page=2');
  });
});

describe('users page · the four states of a page', () => {
  it('shows a placeholder while loading', async () => {
    mockApi({ 'GET /api/me': ADMIN, 'GET /api/admin/users': () => new Promise<never>(() => {}) });
    renderApp('/qt/nguoi-dung');
    expect(await screen.findByLabelText('Đang tải danh sách')).toHaveAttribute('aria-busy', 'true');
  });

  it('says so when nothing matches', async () => {
    mockApi({ 'GET /api/me': ADMIN, 'GET /api/admin/users': list([]) });
    renderApp('/qt/nguoi-dung');
    expect(await screen.findByText('Không tìm thấy tài khoản nào')).toBeInTheDocument();
  });

  it('offers a retry after an error', async () => {
    const api = mockApi({
      'GET /api/me': ADMIN,
      'GET /api/admin/users': apiError(500, 'INTERNAL_ERROR', 'Đã có lỗi xảy ra ở máy chủ.'),
    });
    renderApp('/qt/nguoi-dung');
    expect(await screen.findByText('Không tải được danh sách tài khoản')).toBeInTheDocument();

    api.reply('GET /api/admin/users', list([AN]));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('Nguyễn Văn An')).toBeInTheDocument();
  });

  it('tells a lost connection apart', async () => {
    mockApi({
      'GET /api/me': ADMIN,
      'GET /api/admin/users': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    renderApp('/qt/nguoi-dung');
    expect(await screen.findByText('Không kết nối được tới máy chủ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
  });
});
