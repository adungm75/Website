import {
  DEFAULT_SESSION_CONFIG,
  type DraftSummary,
  type SessionView,
  type Term,
} from '@app/shared';
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';
import { overviewOf } from './overview';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const TEACHER = makeMe({ id: 'gv', role: 'nguoi_day', name: 'Đào Minh Tuấn' });
const TERM: Term = {
  id: 't1',
  academicYearId: 'y1',
  academicYearName: '2026–2027',
  name: 'Học kì 1',
  startDate: '2026-08-01',
  endDate: '2027-01-17',
  status: 'dang_hoc',
};
// 10:00 on 01/12/2026 at the school (UTC+7).
const NOW = '2026-12-01T03:00:00.000Z';
const TIME = { now: NOW, epochMs: Date.parse(NOW) };

const session = (overrides: Partial<SessionView>): SessionView => ({
  id: 'ca',
  title: 'Giữa kì',
  exam: { id: 'e1', title: 'Giữa kì' },
  classroom: { id: 'c1', name: 'Nhóm 01', termId: 't1' },
  assignAt: null,
  openAt: '2026-12-01T07:00:00.000Z',
  closeAt: '2026-12-01T08:00:00.000Z',
  durationMinutes: 45,
  lateFullTime: true,
  maxAttempts: 1,
  config: DEFAULT_SESSION_CONFIG,
  cancelledAt: null,
  state: 'da_giao',
  endsAt: '2026-12-01T08:45:00.000Z',
  createdAt: '2026-11-28T03:00:00.000Z',
  ...overrides,
});

const ONGOING = session({
  id: 'mo',
  title: 'Kiểm tra 15 phút',
  openAt: '2026-12-01T02:30:00.000Z',
  closeAt: '2026-12-01T03:30:00.000Z',
  endsAt: '2026-12-01T03:45:00.000Z',
  state: 'dang_mo',
});
const LATER_TODAY = session({ id: 'chieu', title: 'Thi chiều' });
// 01:00 on 01/12 at the school, though still 30/11 in UTC.
const EARLY_TODAY = session({
  id: 'sang',
  title: 'Thi sáng sớm',
  openAt: '2026-11-30T18:00:00.000Z',
  closeAt: '2026-11-30T19:00:00.000Z',
  endsAt: '2026-11-30T19:45:00.000Z',
  state: 'da_ket_thuc',
});
const TOMORROW = session({
  id: 'mai',
  title: 'Thi ngày mai',
  openAt: '2026-12-02T07:00:00.000Z',
  closeAt: '2026-12-02T08:00:00.000Z',
  endsAt: '2026-12-02T08:45:00.000Z',
});
const CANCELLED = session({ id: 'huy', title: 'Ca đã hủy', state: 'da_huy' });

const DRAFT: DraftSummary = {
  id: 'd1',
  subject: { id: 's1', code: 'CNPM', name: 'Công nghệ phần mềm' },
  source: 'ai',
  questionCount: 10,
  errorCount: 2,
  createdAt: '2026-11-30T03:00:00.000Z',
};

describe('overviewOf', () => {
  it("splits the term's sessions into ongoing and today's, by the school's day", () => {
    const { ongoing, today } = overviewOf(
      [TOMORROW, LATER_TODAY, CANCELLED, ONGOING, EARLY_TODAY],
      Date.parse(NOW),
    );
    expect(ongoing.map((s) => s.id)).toEqual(['mo']);
    // Cancelled and other days are left out; the rest in order of opening.
    expect(today.map((s) => s.id)).toEqual(['sang', 'chieu']);
  });

  it('counts as today an ended session that ran past midnight into today', () => {
    const overnight = session({
      id: 'dem',
      openAt: '2026-11-30T16:30:00.000Z', // 23:30 on 30/11 at the school
      closeAt: '2026-11-30T17:30:00.000Z',
      endsAt: '2026-11-30T17:15:00.000Z', // 00:15 on 01/12
      state: 'da_ket_thuc',
    });
    expect(overviewOf([overnight], Date.parse(NOW)).today).toEqual([overnight]);
  });

  it('keeps a session closed to new entries among the ongoing ones', () => {
    const closing = { ...ONGOING, state: 'dong_vao_thi' as const };
    expect(overviewOf([closing], Date.parse(NOW)).ongoing).toEqual([closing]);
  });
});

describe('teacher overview G1 (US-49)', () => {
  it("shows the ongoing sessions with Giám sát, today's sessions and the drafts", async () => {
    const api = mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/time': TIME,
      'GET /api/sessions': [TOMORROW, LATER_TODAY, CANCELLED, ONGOING, EARLY_TODAY],
      'GET /api/drafts': [DRAFT],
    });
    renderApp('/gv');

    const ongoing = await screen.findByRole('region', { name: 'Đang diễn ra' });
    expect(within(ongoing).getByText('Kiểm tra 15 phút')).toBeInTheDocument();
    expect(
      within(ongoing).getByRole('link', { name: 'Giám sát Kiểm tra 15 phút, Nhóm 01' }),
    ).toHaveAttribute('href', '/gv/ca-thi/mo/giam-sat');

    const today = screen.getByRole('region', { name: 'Ca thi hôm nay' });
    const titles = within(today)
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(titles).toHaveLength(2);
    expect(titles[0]).toMatch(/Thi sáng sớm.*Đã kết thúc.*01:00/);
    expect(titles[1]).toMatch(/Thi chiều.*14:00/);
    expect(within(today).queryByText('Thi ngày mai')).toBeNull();
    expect(within(today).queryByText('Ca đã hủy')).toBeNull();

    const drafts = screen.getByRole('region', { name: 'Bản nháp chờ duyệt' });
    const link = within(drafts).getByRole('link', { name: /CNPM · Trợ lý AI · 10 câu/ });
    expect(link).toHaveAttribute('href', '/gv/nhap-de/d1');
    expect(within(drafts).getByText(/2 lỗi/)).toBeInTheDocument();

    // Filtered by the term chosen in the top bar.
    expect(api.callsTo('GET /api/sessions')[0]?.path).toBe('/api/sessions?termId=t1');
  });

  it('says when nothing is going on and no draft is waiting', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/time': TIME,
      'GET /api/sessions': [TOMORROW],
      'GET /api/drafts': [],
    });
    renderApp('/gv');

    expect(await screen.findByText('Không có ca thi nào đang diễn ra')).toBeInTheDocument();
    expect(screen.getByText('Hôm nay không có ca thi nào')).toBeInTheDocument();
    expect(screen.getByText('Không có bản nháp nào chờ duyệt')).toBeInTheDocument();
  });

  it('offers a retry when the sessions cannot be loaded, and keeps the drafts', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/time': TIME,
      'GET /api/sessions': () => apiError(500, 'INTERNAL', 'Máy chủ gặp sự cố.'),
      'GET /api/drafts': [DRAFT],
    });
    renderApp('/gv');

    expect(await screen.findByText('Không tải được danh sách ca thi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /CNPM · Trợ lý AI/ })).toBeInTheDocument();
  });

  it('names the server clock when that is what failed', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/time': () => apiError(500, 'INTERNAL', 'Máy chủ gặp sự cố.'),
      'GET /api/sessions': [ONGOING],
      'GET /api/drafts': [],
    });
    renderApp('/gv');
    expect(await screen.findByText('Không tải được giờ máy chủ')).toBeInTheDocument();
  });

  it('says the server cannot be reached when the network is down', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/time': TIME,
      'GET /api/sessions': () => {
        throw new TypeError('Failed to fetch');
      },
      'GET /api/drafts': () => apiError(500, 'INTERNAL', 'Máy chủ gặp sự cố.'),
    });
    renderApp('/gv');
    expect(await screen.findByText('Không kết nối được tới máy chủ')).toBeInTheDocument();
    expect(await screen.findByText('Không tải được danh sách bản nháp')).toBeInTheDocument();
  });

  it('shows Giám sát for a session closed to new entries', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [TERM],
      'GET /api/time': TIME,
      'GET /api/sessions': [{ ...ONGOING, state: 'dong_vao_thi' }],
      'GET /api/drafts': [],
    });
    renderApp('/gv');
    expect(
      await screen.findByRole('link', { name: 'Giám sát Kiểm tra 15 phút, Nhóm 01' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Hết giờ vào thi/)).toBeInTheDocument();
  });

  it('says when the school has no term yet', async () => {
    mockApi({
      'GET /api/me': TEACHER,
      'GET /api/terms': [],
      'GET /api/time': TIME,
      'GET /api/drafts': [],
    });
    renderApp('/gv');
    expect(await screen.findByText(/Chưa có kì học nào/)).toBeInTheDocument();
  });
});
