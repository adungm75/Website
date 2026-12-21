import type { AttemptView } from '@app/shared';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRealtime, setRealtimeFactory } from '@/lib/realtime';
import { makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

let socket: FakeRealtime;
let fullscreen: Element | null = null;
const requestFullscreen = vi.fn(async () => {
  fullscreen = document.documentElement;
  document.dispatchEvent(new Event('fullscreenchange'));
});

beforeEach(() => {
  socket = new FakeRealtime();
  setRealtimeFactory(() => socket);
  fullscreen = null;
  requestFullscreen.mockClear();
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => fullscreen,
  });
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
  document.documentElement.requestFullscreen = requestFullscreen;
});
afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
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
  proctoring: { enabled: true, fullscreen: true, camera: 'tat' as const },
  questions: [
    {
      id: 'q1',
      type: 'mot_dap_an',
      content: { stem: 'Câu một?', options: [{ id: 'a', text: 'A' }] },
      points: 1,
    },
  ],
  answers: [],
};

function open(attempt: Partial<AttemptView> = {}) {
  mockApi({ 'GET /api/me': makeMe(), 'GET /api/attempts/bai1': { ...ATTEMPT, ...attempt } });
  renderApp('/lam-bai/bai1');
}
const sent = (event: string) => socket.sent.filter((message) => message.event === event);

describe('the exam page watches the browser (US-31)', () => {
  it('sends what happens to the server as it happens (criterion 1)', async () => {
    open({ proctoring: { ...ATTEMPT.proctoring, fullscreen: false } });
    await screen.findByText('Câu 1 / 1');
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(sent('proctor:event')).toEqual([
      {
        event: 'proctor:event',
        payload: { attemptId: 'bai1', tab: expect.any(String), type: '04', at: expect.any(String) },
      },
    ]);
  });

  it('sends nothing when the session does not proctor', async () => {
    open({ proctoring: { enabled: false, fullscreen: false, camera: 'tat' as const } });
    await screen.findByText('Câu 1 / 1');
    window.dispatchEvent(new Event('blur'));
    expect(sent('proctor:event')).toEqual([]);
    expect(screen.queryByRole('button', { name: /toàn màn hình/ })).toBeNull();
  });

  it('sends a heartbeat at once and every 10 seconds (criterion 4)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open({ proctoring: { enabled: false, fullscreen: false, camera: 'tat' as const } });
    await screen.findByText('Câu 1 / 1');
    expect(sent('attempt:heartbeat')).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(sent('attempt:heartbeat')).toHaveLength(2);
    expect(sent('attempt:heartbeat')[0]!.payload).toMatchObject({ attemptId: 'bai1' });
  });

  it('asks for full screen on a computer, and offers to go back after leaving it (criterion 3)', async () => {
    open();
    const click = userEvent.setup();
    await click.click(await screen.findByRole('button', { name: 'Vào toàn màn hình' }));
    expect(requestFullscreen).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /toàn màn hình/ })).toBeNull();

    act(() => {
      fullscreen = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    expect(screen.getByText(/Bạn đã thoát chế độ toàn màn hình/)).toBeInTheDocument();
    expect(sent('proctor:event').map((message) => message.payload)).toEqual([
      expect.objectContaining({ type: '10' }),
    ]);
    await click.click(screen.getByRole('button', { name: 'Vào lại toàn màn hình' }));
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
  });

  it('protects the questions on a phone until full screen is confirmed', async () => {
    open({ device: 'dien_thoai' });
    const button = await screen.findByRole('button', { name: 'Vào toàn màn hình' });
    expect(screen.queryByText('Câu một?')).toBeNull();
    await userEvent.setup().click(button);
    expect(await screen.findByText(/Câu 1\/1/)).toBeInTheDocument();
  });
});
