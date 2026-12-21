import { examTab } from '@/lib/exam-tab';
import type { AttemptView } from '@app/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: `Lựa chọn ${id}` }));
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
  serverTime: '2026-12-01T01:10:00.000Z',
  violationCount: 0,
  proctoring: { enabled: false, fullscreen: false, camera: 'tat' as const },
  questions: [
    {
      id: 'q1',
      type: 'mot_dap_an',
      content: { stem: 'Câu một?', options: opts('a', 'b') },
      points: 1,
    },
    {
      id: 'q2',
      type: 'mot_dap_an',
      content: { stem: 'Câu hai?', options: opts('a', 'b') },
      points: 1,
    },
    {
      id: 'q3',
      type: 'mot_dap_an',
      content: { stem: 'Câu ba?', options: opts('a', 'b') },
      points: 1,
    },
  ],
  answers: [
    {
      questionId: 'q2',
      response: { choice: 'a' },
      savedAt: '2026-12-01T01:05:00.000Z',
      flagged: true,
    },
  ],
};
const SUBMITTED = { status: 'da_nop', submittedAt: '2026-12-01T01:20:00.000Z' };

describe('submitting (US-29)', () => {
  it('asks once with the count of unanswered and flagged questions, then submits (criterion 1)', async () => {
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': ATTEMPT,
      'POST /api/attempts/bai1/submit': SUBMITTED,
    });
    const { router } = renderApp('/lam-bai/bai1');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('radio', { name: /Lựa chọn b/ }));
    await click.click(screen.getByRole('button', { name: 'Nộp bài' }));

    const dialog = screen.getByRole('alertdialog', { name: 'Nộp bài?' });
    expect(dialog).toHaveTextContent('Còn 1 câu chưa làm · 1 câu đánh dấu xem lại');
    // "Làm tiếp" goes back to the exam.
    await click.click(within(dialog).getByRole('button', { name: 'Làm tiếp' }));
    expect(api.callsTo('POST /api/attempts/bai1/submit')).toHaveLength(0);

    await click.click(screen.getByRole('button', { name: 'Nộp bài' }));
    await click.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Nộp bài' }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/ket-qua/bai1'));
    // The answer not sent yet went with the submit, and the device copy is gone.
    expect(api.callsTo('POST /api/attempts/bai1/submit')[0]?.body).toMatchObject({
      method: 'nguoi_hoc',
      answers: [expect.objectContaining({ questionId: 'q1', response: { choice: 'b' } })],
    });
    expect(window.sessionStorage.getItem(`attempt:${examTab}:bai1:answers`)).toBeNull();
  });

  it('turns the timer amber with a notice at 5 minutes left (criterion 2)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': { ...ATTEMPT, serverTime: '2026-12-01T01:39:58.000Z' },
    });
    renderApp('/lam-bai/bai1');
    const timer = await screen.findByRole('timer');
    expect(timer).not.toHaveAttribute('data-warning');
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByRole('timer')).toHaveAttribute('data-warning', 'true');
    expect(screen.getByTestId('notice')).toHaveTextContent('Còn 5 phút');
    await act(() => vi.advanceTimersByTimeAsync(5500));
    expect(screen.queryByText('Còn 5 phút')).toBeNull();
  });

  it('submits by itself when time is up and says so (criterion 3)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': { ...ATTEMPT, serverTime: '2026-12-01T01:44:58.000Z' },
      'POST /api/attempts/bai1/submit': SUBMITTED,
    });
    renderApp('/lam-bai/bai1');
    await screen.findByRole('timer');
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(await screen.findByText('Hết giờ, bài đã được nộp tự động.')).toBeInTheDocument();
    expect(api.callsTo('POST /api/attempts/bai1/submit')).toHaveLength(1);
    expect(api.callsTo('POST /api/attempts/bai1/submit')[0]?.body).toMatchObject({
      method: 'het_gio',
    });
    expect(screen.getByRole('link', { name: 'Xem kết quả' })).toHaveAttribute(
      'href',
      '/ket-qua/bai1',
    );
  });

  it('keeps trying the time-up submit until the network lets it through', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let up = false;
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': { ...ATTEMPT, serverTime: '2026-12-01T01:44:58.000Z' },
      'POST /api/attempts/bai1/submit': () => {
        if (!up) throw new TypeError('Failed to fetch');
        return SUBMITTED;
      },
    });
    renderApp('/lam-bai/bai1');
    await screen.findByRole('timer');
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(await screen.findByText('Hết giờ. Đang nộp bài…')).toBeInTheDocument();
    // The exam is out of reach meanwhile.
    expect(screen.queryByRole('radio')).toBeNull();
    up = true;
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(await screen.findByText('Hết giờ, bài đã được nộp tự động.')).toBeInTheDocument();
    expect(api.callsTo('POST /api/attempts/bai1/submit').length).toBeGreaterThanOrEqual(2);
  });

  it('takes an attempt already submitted elsewhere as done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': { ...ATTEMPT, serverTime: '2026-12-01T01:44:58.000Z' },
      'POST /api/attempts/bai1/submit': apiError(409, 'ATTEMPT_CLOSED', 'Bài làm này đã được nộp.'),
    });
    renderApp('/lam-bai/bai1');
    await screen.findByRole('timer');
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(await screen.findByText('Hết giờ, bài đã được nộp tự động.')).toBeInTheDocument();
  });

  it('does not say "Còn 5 phút" when opened with less than that left', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': { ...ATTEMPT, serverTime: '2026-12-01T01:44:30.000Z' },
    });
    renderApp('/lam-bai/bai1');
    expect(await screen.findByRole('timer')).toHaveAttribute('data-warning', 'true');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByTestId('notice')).toHaveTextContent('');
  });

  it('says why a submit failed and lets the learner try again', async () => {
    let fail = true;
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': ATTEMPT,
      'POST /api/attempts/bai1/submit': () =>
        fail
          ? apiError(500, 'INTERNAL_ERROR', 'Máy chủ đang gặp sự cố. Vui lòng thử lại.')
          : SUBMITTED,
    });
    const { router } = renderApp('/lam-bai/bai1');
    const click = userEvent.setup();
    const send = async () => {
      await click.click(await screen.findByRole('button', { name: 'Nộp bài' }));
      await click.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Nộp bài' }),
      );
    };
    await send();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Chưa nộp được bài: Máy chủ đang gặp sự cố. Vui lòng thử lại.',
    );
    fail = false;
    await click.click(screen.getByRole('button', { name: 'Thử nộp lại' }));
    await click.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Nộp bài' }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/ket-qua/bai1'));
    expect(api.callsTo('POST /api/attempts/bai1/submit')).toHaveLength(2);
  });

  it('on a phone submits from the question sheet only', async () => {
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': { ...ATTEMPT, device: 'dien_thoai' },
      'POST /api/attempts/bai1/submit': SUBMITTED,
    });
    renderApp('/lam-bai/bai1');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('button', { name: /Bảng câu hỏi/ }));
    await click.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Nộp bài' }));
    expect(screen.getByRole('alertdialog', { name: 'Nộp bài?' })).toHaveTextContent(
      'Còn 2 câu chưa làm · 1 câu đánh dấu xem lại',
    );
  });
});
