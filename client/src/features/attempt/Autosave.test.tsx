import { examTab } from '@/lib/exam-tab';
import type { AttemptView, SaveAnswersInput } from '@app/shared';
import { act, screen, waitFor } from '@testing-library/react';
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
  ],
  answers: [],
};
const SAVED = { savedAt: '2026-12-01T01:10:12.000Z', stored: 1 };

const stored = () =>
  JSON.parse(window.sessionStorage.getItem(`attempt:${examTab}:bai1:answers`) ?? '{}');
const sentAnswers = (body: unknown) => (body as SaveAnswersInput).answers;

describe('autosave (US-28)', () => {
  it('keeps a choice on the device at once, before anything is sent (criterion 1)', async () => {
    const api = mockApi({ 'GET /api/me': makeMe(), 'GET /api/attempts/bai1': ATTEMPT });
    renderApp('/lam-bai/bai1');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('radio', { name: /Lựa chọn b/ }));
    expect(stored().answers.q1).toMatchObject({ response: { choice: 'b' }, flagged: false });
    expect(stored().pending).toEqual(['q1']);
    expect(api.callsTo('PUT /api/attempts/bai1/answers')).toHaveLength(0);
    expect(screen.getByText('Chưa gửi')).toBeInTheDocument();
  });

  it('sends every 10 seconds and when the question changes, then says when (criterion 2)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': ATTEMPT,
      'PUT /api/attempts/bai1/answers': SAVED,
    });
    renderApp('/lam-bai/bai1');
    const click = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await click.click(await screen.findByRole('radio', { name: /Lựa chọn b/ }));
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    await waitFor(() => expect(api.callsTo('PUT /api/attempts/bai1/answers')).toHaveLength(1));
    expect(sentAnswers(api.callsTo('PUT /api/attempts/bai1/answers')[0]!.body)).toEqual([
      { questionId: 'q1', response: { choice: 'b' }, savedAt: expect.any(String), flagged: false },
    ]);
    expect(await screen.findByText('Đã lưu lúc 08:10')).toBeInTheDocument();

    // A change of question sends at once.
    await click.click(screen.getByRole('radio', { name: /Lựa chọn a/ }));
    await click.click(screen.getByRole('button', { name: /Câu sau/ }));
    await waitFor(() => expect(api.callsTo('PUT /api/attempts/bai1/answers')).toHaveLength(2));
    expect(stored().pending).toEqual([]);
  });

  it('keeps going without a network, then sends the latest once it is back (criteria 3 and 4)', async () => {
    let up = false;
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': ATTEMPT,
      'PUT /api/attempts/bai1/answers': () => {
        if (!up) throw new TypeError('Failed to fetch');
        return SAVED;
      },
    });
    renderApp('/lam-bai/bai1');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('radio', { name: /Lựa chọn a/ }));
    await click.click(screen.getByRole('button', { name: /Câu sau/ }));
    expect(
      await screen.findByText('Mất kết nối, đáp án vẫn được lưu trên máy.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('timer')).toBeInTheDocument();
    await click.click(screen.getByRole('button', { name: /Câu trước/ }));
    await click.click(screen.getByRole('radio', { name: /Lựa chọn b/ }));
    expect(stored().pending).toEqual(['q1']);

    up = true;
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() =>
      expect(screen.queryByText('Mất kết nối, đáp án vẫn được lưu trên máy.')).toBeNull(),
    );
    const last = api.callsTo('PUT /api/attempts/bai1/answers').at(-1)!;
    expect(sentAnswers(last.body)).toEqual([
      expect.objectContaining({ response: { choice: 'b' } }),
    ]);
    expect(stored().pending).toEqual([]);
  });

  it('shows and sends again after a reload what the server did not get (criterion 3)', async () => {
    window.sessionStorage.setItem(
      `attempt:${examTab}:bai1:answers`,
      JSON.stringify({
        answers: {
          q1: { response: { choice: 'b' }, savedAt: '2026-12-01T01:09:00.000Z', flagged: true },
        },
        pending: ['q1'],
      }),
    );
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': {
        ...ATTEMPT,
        answers: [
          {
            questionId: 'q1',
            response: { choice: 'a' },
            savedAt: '2026-12-01T01:05:00.000Z',
            flagged: false,
          },
        ],
      },
    });
    renderApp('/lam-bai/bai1');
    expect(await screen.findByRole('radio', { name: /Lựa chọn b/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Đã đánh dấu' })).toBeInTheDocument();
    expect(stored().pending).toEqual(['q1']);
  });

  it('sends again right after a save that was on its way when the question changed', async () => {
    let release: (() => void) | undefined;
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': ATTEMPT,
      'PUT /api/attempts/bai1/answers': async () => {
        if (!release) await new Promise<void>((resolve) => (release = resolve));
        return SAVED;
      },
    });
    renderApp('/lam-bai/bai1');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('radio', { name: /Lựa chọn a/ }));
    await click.click(screen.getByRole('button', { name: /Câu sau/ }));
    await waitFor(() => expect(api.callsTo('PUT /api/attempts/bai1/answers')).toHaveLength(1));
    // While the first is still on its way, another answer and another change of question.
    await click.click(screen.getByRole('radio', { name: /Lựa chọn b/ }));
    await click.click(screen.getByRole('button', { name: /Câu trước/ }));
    expect(api.callsTo('PUT /api/attempts/bai1/answers')).toHaveLength(1);
    release!();
    await waitFor(() => expect(api.callsTo('PUT /api/attempts/bai1/answers')).toHaveLength(2));
    expect(sentAnswers(api.callsTo('PUT /api/attempts/bai1/answers')[1]!.body)).toEqual([
      expect.objectContaining({ questionId: 'q2', response: { choice: 'b' } }),
    ]);
  });

  it('gives up a send that hangs, and says the network is gone', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': ATTEMPT,
    });
    // A connection that never answers, but can be aborted.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/me')) return Response.json(makeMe());
        if (url.endsWith('/api/attempts/bai1')) return Response.json(ATTEMPT);
        if (url.endsWith('/api/config'))
          return Response.json({
            schoolType: 'dai_hoc',
            schoolName: 'T',
            systemName: 'Thi trắc nghiệm',
            signInMethods: ['email'],
            devLogin: false,
          });
        if (url.endsWith('/api/attempts/bai1/answers')) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
          });
        }
        return Response.json({});
      }),
    );
    renderApp('/lam-bai/bai1');
    const click = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await click.click(await screen.findByRole('radio', { name: /Lựa chọn a/ }));
    await click.click(screen.getByRole('button', { name: /Câu sau/ }));
    await act(() => vi.advanceTimersByTimeAsync(8_500));
    expect(
      await screen.findByText('Mất kết nối, đáp án vẫn được lưu trên máy.'),
    ).toBeInTheDocument();
    expect(stored().pending).toEqual(['q1']);
  });

  it('drops an answer the server refuses and keeps sending the others', async () => {
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': ATTEMPT,
      'PUT /api/attempts/bai1/answers': (call) => {
        const answers = sentAnswers(call.body);
        const bad = answers.findIndex((item) => item.questionId === 'q1');
        return bad >= 0
          ? apiError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', [
              { path: `answers.${bad}.response`, message: 'Sai dạng.' },
            ])
          : SAVED;
      },
    });
    renderApp('/lam-bai/bai1');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('radio', { name: /Lựa chọn a/ }));
    await click.click(screen.getByRole('button', { name: /Câu sau/ }));
    await click.click(screen.getByRole('radio', { name: /Lựa chọn b/ }));
    await click.click(screen.getByRole('button', { name: /Câu trước/ }));
    await waitFor(() => expect(stored().pending).toEqual([]));
    expect(api.callsTo('PUT /api/attempts/bai1/answers').length).toBeGreaterThanOrEqual(2);
  });

  it('says so when the session has expired, keeping the answers', async () => {
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': ATTEMPT,
      'PUT /api/attempts/bai1/answers': apiError(401, 'UNAUTHENTICATED', 'Bạn cần đăng nhập.'),
    });
    renderApp('/lam-bai/bai1');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('radio', { name: /Lựa chọn a/ }));
    await click.click(screen.getByRole('button', { name: /Câu sau/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Phiên đăng nhập đã hết');
    expect(stored().pending).toEqual(['q1']);
  });

  it('stops sending once the attempt is over on the server', async () => {
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/attempts/bai1': ATTEMPT,
      'PUT /api/attempts/bai1/answers': apiError(
        409,
        'ATTEMPT_CLOSED',
        'Bài làm đã kết thúc, không lưu thêm được.',
      ),
    });
    renderApp('/lam-bai/bai1');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('radio', { name: /Lựa chọn a/ }));
    await click.click(screen.getByRole('button', { name: /Câu sau/ }));
    expect(await screen.findByText('Bài đã kết thúc')).toBeInTheDocument();
    // Nothing of the attempt stays on the device.
    expect(window.sessionStorage.getItem(`attempt:${examTab}:bai1:answers`)).toBeNull();
    await click.click(screen.getByRole('radio', { name: /Lựa chọn a/ }));
    await click.click(screen.getByRole('button', { name: /Câu trước/ }));
    expect(api.callsTo('PUT /api/attempts/bai1/answers')).toHaveLength(1);
  });
});
