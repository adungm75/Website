import type { Term } from '@app/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const TEACHER = makeMe({ id: 'gv', role: 'nguoi_day', name: 'Đào Minh Tuấn' });

const term = (overrides: Partial<Term>): Term => ({
  id: 't1',
  academicYearId: 'y1',
  academicYearName: '2026–2027',
  name: 'Học kì 1',
  startDate: '2026-08-01',
  endDate: '2027-01-17',
  status: 'dang_hoc',
  ...overrides,
});

// Newest first, as the server sends them.
const SUMMER = term({
  id: 't3',
  name: 'Học kì hè',
  startDate: '2027-07-01',
  endDate: '2027-07-31',
});
const SECOND = term({ id: 't2', name: 'Học kì 2', startDate: '2027-01-18', endDate: '2027-06-30' });
const OLD = term({
  id: 't0',
  academicYearId: 'y0',
  academicYearName: '2025–2026',
  name: 'Học kì 2',
  startDate: '2026-01-19',
  endDate: '2026-06-30',
  status: 'da_ket_thuc',
});
const FIRST = term({});

const picker = () => screen.findByRole('combobox', { name: 'Kì học' });

describe('term picker in the staff top bar (US-13)', () => {
  it('starts on the newest term that is still running', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [{ ...SUMMER, status: 'da_ket_thuc' }, SECOND, FIRST, OLD],
    });
    renderApp('/gv');

    const select = await picker();
    await waitFor(() => expect(select).toHaveDisplayValue('Học kì 2 · 2026–2027'));
    expect(
      screen.getByRole('option', { name: 'Học kì 2 · 2025–2026 (đã kết thúc)' }),
    ).toBeInTheDocument();
  });

  it('keeps the choice when moving to another page and after a reload', async () => {
    mockApi({ 'GET /api/me': TEACHER, 'GET /api/terms': [SECOND, FIRST] });
    const { router } = renderApp('/gv');
    const click = userEvent.setup();

    await click.selectOptions(await picker(), 't1');
    await click.click(screen.getAllByRole('link', { name: 'Lớp học' })[0]!);
    await waitFor(() => expect(router.state.location.pathname).toBe('/gv/lop'));
    expect(await picker()).toHaveDisplayValue('Học kì 1 · 2026–2027');

    // A fresh app in the same browser remembers it too.
    document.body.innerHTML = '';
    renderApp('/gv/ca-thi');
    await waitFor(async () => expect(await picker()).toHaveDisplayValue('Học kì 1 · 2026–2027'));
  });

  it('falls back to the default when the remembered term is gone', async () => {
    window.localStorage.setItem('selectedTermId:gv', 'da-xoa');
    mockApi({ 'GET /api/me': TEACHER, 'GET /api/terms': [SECOND, FIRST] });
    renderApp('/gv');
    await waitFor(async () => expect(await picker()).toHaveDisplayValue('Học kì 2 · 2026–2027'));
  });

  it('says a finished term is read-only', async () => {
    mockApi({ 'GET /api/me': TEACHER, 'GET /api/terms': [FIRST, OLD] });
    renderApp('/gv');
    const click = userEvent.setup();

    await click.selectOptions(await picker(), 't0');
    expect(
      await screen.findByText(
        'Học kì 2 · 2025–2026 đã kết thúc: chỉ xem được dữ liệu, không tạo lớp hay giao bài mới.',
      ),
    ).toBeInTheDocument();
  });

  it('tells the teacher when no term exists yet', async () => {
    mockApi({ 'GET /api/me': TEACHER, 'GET /api/terms': [] });
    renderApp('/gv');
    expect(await picker()).toBeDisabled();
    expect(screen.getByRole('option', { name: 'Chưa có kì học' })).toBeInTheDocument();
  });

  it('offers a retry when the terms cannot be loaded', async () => {
    let fail = true;
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': () =>
        fail ? apiError(500, 'INTERNAL_ERROR', 'Đã có lỗi xảy ra ở máy chủ.') : [FIRST],
    });
    renderApp('/gv');
    const click = userEvent.setup();

    const retry = await screen.findByRole('button', { name: 'Không tải được kì học, thử lại' });
    fail = false;
    await click.click(retry);
    expect(await picker()).toHaveDisplayValue('Học kì 1 · 2026–2027');
  });
  it('shows the read-only notice on teacher pages only', async () => {
    mockApi({
      'GET /api/me': makeMe({ id: 'admin', role: 'quan_tri' }),
      'GET /api/terms': [OLD],
      'GET /api/admin/users': { items: [], total: 0, page: 1, pageSize: 20 },
    });
    renderApp('/qt/nguoi-dung');
    expect(await picker()).toHaveDisplayValue('Học kì 2 · 2025–2026 (đã kết thúc)');
    expect(screen.queryByText(/đã kết thúc: chỉ xem được/)).toBeNull();
  });

  it('remembers the choice per account', async () => {
    window.localStorage.setItem('selectedTermId:someone-else', 't1');
    mockApi({ 'GET /api/me': TEACHER, 'GET /api/terms': [SECOND, FIRST] });
    renderApp('/gv');
    await waitFor(async () => expect(await picker()).toHaveDisplayValue('Học kì 2 · 2026–2027'));
  });
});
