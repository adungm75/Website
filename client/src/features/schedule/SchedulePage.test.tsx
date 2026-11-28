import type { LearnerSession, Term } from '@app/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const LEARNER = makeMe();
const term = (id: string, name: string, status: Term['status']): Term => ({
  id,
  academicYearId: 'y1',
  academicYearName: '2026–2027',
  name,
  startDate: '2026-08-01',
  endDate: '2027-01-17',
  status,
});
const TERMS = [
  term('t0', 'Học kì hè', 'da_ket_thuc'),
  term('t1', 'Học kì 1', 'dang_hoc'),
  term('t2', 'Học kì 2', 'dang_hoc'),
];
const session = (id: string, title: string, extra: Partial<LearnerSession>): LearnerSession => ({
  id,
  title,
  classroom: { id: 'c1', name: 'Nhóm 01' },
  subjectName: 'Công nghệ phần mềm',
  termId: 't1',
  openAt: '2026-12-01T01:00:00.000Z',
  closeAt: '2026-12-01T02:00:00.000Z',
  durationMinutes: 45,
  state: 'da_giao',
  attemptsUsed: 0,
  maxAttempts: 1,
  hasActiveAttempt: false,
  ...extra,
});

const section = (name: RegExp) => screen.getByRole('region', { name });

describe('learner schedule (H1, US-25)', () => {
  it('groups the sessions into open, coming and past (criterion 1)', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/terms': TERMS,
      'GET /api/me/schedule': [
        session('s1', 'Giữa kì', { state: 'dang_mo' }),
        session('s2', 'Cuối kì', { state: 'da_giao' }),
        session('s3', 'Kiểm tra 15 phút', { state: 'da_ket_thuc', attemptsUsed: 1 }),
        session('s4', 'Bị hủy', { state: 'da_huy' }),
      ],
    });
    renderApp('/lich-thi');

    expect(await screen.findByRole('heading', { name: 'Đang mở (1)' })).toBeInTheDocument();
    const open = section(/Đang mở/);
    expect(within(open).getByRole('link', { name: 'Vào thi' })).toHaveAttribute(
      'href',
      '/ca-thi/s1/chuan-bi',
    );
    const coming = section(/Sắp tới/);
    expect(within(coming).getByText('Mở lúc 08:00 · 01/12/2026')).toBeInTheDocument();
    expect(within(coming).queryByRole('link', { name: 'Vào thi' })).toBeNull();
    const past = section(/Đã qua/);
    expect(within(past).getByText('Đã kết thúc · đã làm')).toBeInTheDocument();
    // A cancelled session has no way in (US-22 criterion 5).
    expect(within(past).getByText('Ca thi đã bị hủy')).toBeInTheDocument();
    expect(within(past).queryByRole('link')).toBeNull();
  });

  it('takes the learner back to an attempt in progress, even after the close time', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/terms': TERMS,
      'GET /api/me/schedule': [
        session('s1', 'Giữa kì', {
          state: 'dong_vao_thi',
          attemptsUsed: 1,
          hasActiveAttempt: true,
        }),
        session('s2', 'Cuối kì', { state: 'da_giao' }),
      ],
    });
    renderApp('/lich-thi');
    const open = await screen.findByRole('region', { name: /Đang mở/ });
    expect(within(open).getByText('Bạn đang làm dở bài này')).toBeInTheDocument();
    expect(within(open).getByRole('link', { name: 'Làm tiếp' })).toHaveAttribute(
      'href',
      '/ca-thi/s1/chuan-bi',
    );
    expect(within(section(/Sắp tới/)).getByRole('link', { name: 'Xem chi tiết' })).toHaveAttribute(
      'href',
      '/ca-thi/s2/chuan-bi',
    );
  });

  it('shows every term when none is going on, and offers a retry on error', async () => {
    let fail = true;
    const api = mockApi({
      'GET /api/me': LEARNER,
      'GET /api/terms': [term('t0', 'Học kì hè', 'da_ket_thuc')],
      'GET /api/me/schedule': () =>
        fail ? apiError(500, 'INTERNAL_ERROR', 'Đã có lỗi xảy ra ở máy chủ.') : [],
    });
    renderApp('/lich-thi');
    const click = userEvent.setup();
    expect(await screen.findByText('Không tải được lịch thi')).toBeInTheDocument();
    expect(api.callsTo('GET /api/me/schedule')[0]?.path).toBe('/api/me/schedule');
    fail = false;
    await click.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Chưa có ca thi nào')).toBeInTheDocument();
  });

  it('suggests every term when the chosen one has nothing', async () => {
    const api = mockApi({
      'GET /api/me': LEARNER,
      'GET /api/terms': TERMS,
      'GET /api/me/schedule': [],
    });
    renderApp('/lich-thi');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('button', { name: 'Xem mọi kì' }));
    await waitFor(() =>
      expect(api.callsTo('GET /api/me/schedule').at(-1)?.path).toBe('/api/me/schedule'),
    );
    expect(
      await screen.findByRole('link', { name: 'Vào lớp bằng mã tham gia' }),
    ).toBeInTheDocument();
  });

  it('has no way in once every attempt is used', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/terms': TERMS,
      'GET /api/me/schedule': [session('s1', 'Giữa kì', { state: 'dang_mo', attemptsUsed: 1 })],
    });
    renderApp('/lich-thi');
    expect(await screen.findByText('Đã làm 1/1 lần')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Vào thi' })).toBeNull();
  });

  it('filters by term, starting from the current one (criterion 2)', async () => {
    const api = mockApi({
      'GET /api/me': LEARNER,
      'GET /api/terms': TERMS,
      'GET /api/me/schedule': [session('s1', 'Giữa kì', {})],
    });
    renderApp('/lich-thi');
    const click = userEvent.setup();

    await screen.findByText('Giữa kì');
    expect(api.callsTo('GET /api/me/schedule')[0]?.path).toBe('/api/me/schedule?termId=t1');
    await click.selectOptions(screen.getByLabelText('Kì học'), 't2');
    await waitFor(() =>
      expect(api.callsTo('GET /api/me/schedule').at(-1)?.path).toBe('/api/me/schedule?termId=t2'),
    );
    await click.selectOptions(screen.getByLabelText('Kì học'), 'all');
    await waitFor(() =>
      expect(api.callsTo('GET /api/me/schedule').at(-1)?.path).toBe('/api/me/schedule'),
    );
  });

  it('suggests joining a class when there is nothing (criterion 3)', async () => {
    mockApi({ 'GET /api/me': LEARNER, 'GET /api/terms': [], 'GET /api/me/schedule': [] });
    renderApp('/lich-thi');
    expect(await screen.findByText('Chưa có ca thi nào')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vào lớp bằng mã tham gia' })).toHaveAttribute(
      'href',
      '/lop',
    );
  });
});
