import type { AttemptView, ViolationNotice } from '@app/shared';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRealtime, setRealtimeFactory } from '@/lib/realtime';
import { apiError, DEFAULT_CONFIG, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

let socket: FakeRealtime;
beforeEach(() => {
  socket = new FakeRealtime();
  setRealtimeFactory(() => socket);
});
afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

const ATTEMPT: AttemptView = {
  id: 'bai1',
  sessionId: 'ca1',
  title: 'Giữa kì',
  classroomName: 'Nhóm 01',
  attemptNo: 1,
  maxAttempts: 1,
  status: 'dang_lam',
  device: 'may_tinh',
  startedAt: '2026-12-01T01:00:00.000Z',
  deadlineAt: '2026-12-01T01:45:00.000Z',
  submittedAt: null,
  serverTime: '2026-12-01T01:12:45.000Z',
  violationCount: 0,
  proctoring: { enabled: true, fullscreen: false, camera: 'tat' as const },
  questions: [
    {
      id: 'q1',
      type: 'mot_dap_an',
      content: { stem: 'Câu một?', options: [{ id: 'a', text: 'A' }] },
      points: 1,
    },
    {
      id: 'q2',
      type: 'mot_dap_an',
      content: { stem: 'Câu hai?', options: [{ id: 'a', text: 'A' }] },
      points: 1,
    },
  ],
  answers: [
    {
      questionId: 'q1',
      response: { choice: 'a' },
      savedAt: '2026-12-01T01:05:00.000Z',
      flagged: false,
    },
  ],
};

const VIOLATIONS = {
  violations: [
    {
      id: 'v1',
      type: '04',
      level: 1,
      reason: 'Chuyển sang tab khác',
      at: '2026-12-01T01:20:00.000Z',
    },
    {
      id: 'v2',
      type: '05',
      level: 2,
      reason: 'Rời trang thi hoặc ẩn trang',
      at: '2026-12-01T01:25:00.000Z',
    },
    {
      id: 'v3',
      type: '07',
      level: 3,
      reason: 'Cửa sổ mất tiêu điểm',
      at: '2026-12-01T01:30:00.000Z',
    },
    {
      id: 'v4',
      type: '10',
      level: 4,
      reason: 'Thoát chế độ toàn màn hình',
      at: '2026-12-01T01:36:00.000Z',
    },
  ],
};

function open(attempt: Partial<AttemptView> = {}, schoolType: 'dai_hoc' | 'pho_thong' = 'dai_hoc') {
  mockApi({
    'GET /api/me': makeMe(),
    'GET /api/config': { ...DEFAULT_CONFIG, schoolType },
    'GET /api/attempts/bai1': { ...ATTEMPT, ...attempt },
    'GET /api/attempts/bai1/violations': VIOLATIONS,
    'GET /api/attempts/bai1/result': { score: null, maxScore: null },
  });
  renderApp('/lam-bai/bai1');
}

const notice = (level: number, extra: Partial<ViolationNotice> = {}): ViolationNotice => ({
  attemptId: 'bai1',
  violationId: `v${level}`,
  type: '05',
  level,
  count: Math.min(level, 3),
  reason: 'Rời trang thi hoặc ẩn trang',
  at: '2026-12-01T01:33:00.000Z',
  ...extra,
});
const deliver = (payload: ViolationNotice) =>
  act(() => socket.deliver('attempt:violation', payload));

describe('the four violation levels on the learner’s page (US-33, section 10.7)', () => {
  it('level 1: a toast that hides itself after 5 seconds, and the chip reads 1/3 (criterion 1)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open();
    await screen.findByText('Câu 1 / 2');
    expect(screen.getByText('Cảnh báo 0/3')).toBeInTheDocument();
    deliver(notice(1));
    expect(screen.getByText('Bạn vừa rời trang thi. Đây là nhắc nhở 1/3.')).toBeInTheDocument();
    expect(screen.getByText('Cảnh báo 1/3')).toHaveAttribute('data-level', '1');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.queryByText(/Đây là nhắc nhở 1\/3/)).toBeNull();
  });

  it('level 2: a yellow alert dialog with the reason and time, until "Đã hiểu" (criterion 2)', async () => {
    open({ violationCount: 1 });
    const click = userEvent.setup();
    await screen.findByText('Câu 1 / 2');
    deliver(notice(2, { at: '2026-12-01T03:33:00.000Z' }));
    const dialog = screen.getByRole('alertdialog', { name: /Bạn vừa rời trang thi/ });
    expect(within(dialog).getByText('Cảnh báo 2/3')).toBeInTheDocument();
    expect(dialog).toHaveAttribute('data-level', '2');
    expect(within(dialog).getByText(/Đây là vi phạm thứ 2 của bạn/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Lúc 10:33/)).toBeInTheDocument();
    expect(
      screen.getByText('Cảnh báo 2/3', { selector: '[data-testid="warning-chip"]' }),
    ).toBeInTheDocument();
    await click.click(within(dialog).getByRole('button', { name: 'Đã hiểu' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('level 3: a red box saying the next one stops the attempt, until the learner goes on (criterion 3)', async () => {
    open({ violationCount: 2 });
    const click = userEvent.setup();
    await screen.findByText('Câu 1 / 2');
    deliver(notice(3));
    const dialog = screen.getByRole('alertdialog', { name: 'Lần vi phạm tiếp theo sẽ dừng bài' });
    expect(dialog).toHaveAttribute('data-level', '3');
    expect(within(dialog).getByText('Báo đỏ · Cảnh báo 3/3')).toBeInTheDocument();
    expect(within(dialog).getByText(/giảng viên có thể gỡ vi phạm này/)).toBeInTheDocument();
    expect(within(dialog).getByText(/đã báo cho giảng viên/)).toBeInTheDocument();
    await click.click(within(dialog).getByRole('button', { name: 'Tôi đã hiểu, làm bài tiếp' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('Câu 1 / 2')).toBeInTheDocument();
  });

  it('level 4: the exam is replaced by "Bài thi đã dừng" with the time, answered count and every violation (criterion 4)', async () => {
    open({ violationCount: 3 });
    await screen.findByText('Câu 1 / 2');
    deliver(notice(4, { at: '2026-12-01T03:36:00.000Z' }));
    act(() =>
      socket.deliver('attempt:updated', { attemptId: 'bai1', status: 'bi_dung', count: 3 }),
    );
    expect(await screen.findByRole('heading', { name: 'Bài thi đã dừng' })).toBeInTheDocument();
    expect(screen.queryByText('Câu 1 / 2')).toBeNull();
    expect(screen.getByText(/vi phạm lần thứ 4 lúc 10:36/)).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Các lần vi phạm' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(within(list).getByText('Dừng bài')).toBeInTheDocument();
    expect(within(list).getByText('Báo đỏ')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang chủ' })).toBeInTheDocument();
  });

  it('keeps a dialog open on Escape and holds the exam keys behind it', async () => {
    open({ violationCount: 1 });
    const click = userEvent.setup();
    await screen.findByText('Câu 1 / 2');
    deliver(notice(2));
    await click.keyboard('{Escape}');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await click.keyboard('{ArrowRight}');
    await click.keyboard('a');
    await click.click(screen.getByRole('button', { name: 'Đã hiểu' }));
    expect(screen.getByText('Câu 1 / 2')).toBeInTheDocument();
  });

  it('offers to try again when the list of violations cannot be loaded', async () => {
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': { ...ATTEMPT, status: 'bi_dung', violationCount: 3 },
      'GET /api/attempts/bai1/violations': apiError(500, 'INTERNAL', 'Lỗi máy chủ.'),
      'GET /api/attempts/bai1/result': { score: null, maxScore: null, level: 'chi_diem' },
    });
    renderApp('/lam-bai/bai1');
    expect(await screen.findByText(/Không tải được danh sách vi phạm/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
    expect(screen.getByText('Hiện sau khi ca thi kết thúc')).toBeInTheDocument();
  });

  it('shows the stopped page when a stopped attempt is opened again', async () => {
    open({ status: 'bi_dung', violationCount: 3, submittedAt: '2026-12-01T03:36:00.000Z' });
    expect(await screen.findByRole('heading', { name: 'Bài thi đã dừng' })).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Các lần vi phạm' })).toBeInTheDocument();
  });

  it('says "giáo viên" at a school (criterion 5)', async () => {
    open({ violationCount: 2 }, 'pho_thong');
    await screen.findByText('Câu 1 / 2');
    deliver(notice(3));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(/giáo viên có thể gỡ vi phạm này/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/giảng viên/)).toBeNull();
  });

  it('ignores a notice of another attempt', async () => {
    open();
    await screen.findByText('Câu 1 / 2');
    deliver(notice(2, { attemptId: 'other' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('Cảnh báo 0/3')).toBeInTheDocument();
  });
});

describe('the learner hears what the teacher did (US-36)', () => {
  it('sees the new count at once when a violation is dismissed (criterion 1)', async () => {
    open({ violationCount: 2 });
    await screen.findByText('Câu 1 / 2');
    act(() =>
      socket.deliver('attempt:updated', { attemptId: 'bai1', status: 'dang_lam', count: 1 }),
    );
    expect(screen.getByText('Cảnh báo 1/3')).toBeInTheDocument();
  });

  it('sees the timer move when given extra minutes (criterion 3)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2030-01-01T00:00:00.000Z') });
    open();
    await screen.findByText('Câu 1 / 2');
    expect(screen.getByRole('timer')).toHaveTextContent('32:15');
    act(() =>
      socket.deliver('attempt:updated', {
        attemptId: 'bai1',
        status: 'dang_lam',
        count: 0,
        deadlineAt: '2026-12-01T01:50:00.000Z',
      }),
    );
    expect(screen.getByRole('timer')).toHaveTextContent('37:15');
  });

  it('goes back to the exam when a stopped attempt is reopened (criterion 2)', async () => {
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': { ...ATTEMPT, status: 'bi_dung', violationCount: 3 },
      'GET /api/attempts/bai1/violations': VIOLATIONS,
      'GET /api/attempts/bai1/result': { score: null, maxScore: null, level: 'chi_diem' },
    });
    renderApp('/lam-bai/bai1');
    await screen.findByRole('heading', { name: 'Bài thi đã dừng' });
    api.reply('GET /api/attempts/bai1', {
      ...ATTEMPT,
      violationCount: 3,
      deadlineAt: '2026-12-01T02:00:00.000Z',
    });
    act(() =>
      socket.deliver('attempt:updated', {
        attemptId: 'bai1',
        status: 'dang_lam',
        count: 3,
        deadlineAt: '2026-12-01T02:00:00.000Z',
      }),
    );
    expect(await screen.findByText('Câu 1 / 2')).toBeInTheDocument();
    expect(screen.getByText('Cảnh báo 3/3')).toBeInTheDocument();
  });
});

describe('reopened while the stopped page is on screen', () => {
  it('goes back to the exam even when the deadline did not move', async () => {
    open({ violationCount: 3 });
    await screen.findByText('Câu 1 / 2');
    deliver(notice(4));
    expect(await screen.findByRole('heading', { name: 'Bài thi đã dừng' })).toBeInTheDocument();
    act(() =>
      socket.deliver('attempt:updated', { attemptId: 'bai1', status: 'dang_lam', count: 3 }),
    );
    expect(await screen.findByText('Câu 1 / 2')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Bài thi đã dừng' })).toBeNull();
  });
});
