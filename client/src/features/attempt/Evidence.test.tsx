import type { AttemptView, ViolationNotice } from '@app/shared';
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRealtime, setRealtimeFactory } from '@/lib/realtime';
import { makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';
import type { CameraStatus } from './camera/camera-monitor';

// The camera itself is tested in camera/; here it gives a picture and a photo when asked.
const camera = vi.hoisted(() => ({
  status: { kind: 'running', faces: 1 } as CameraStatus,
  photo: new Blob(['jpeg'], { type: 'image/jpeg' }) as Blob | null,
}));
vi.mock('./camera/use-camera', () => ({
  useCamera: (_device: string, enabled: boolean) => ({
    status: enabled ? camera.status : null,
    stream: null,
    state: () => ({ cameraOn: enabled }),
    snapshot: () => (enabled ? () => Promise.resolve(camera.photo) : null),
    retry: () => undefined,
  }),
}));

let socket: FakeRealtime;
beforeEach(() => {
  socket = new FakeRealtime();
  socket.answer = () => ({ kept: true, violationId: 'vp1' });
  setRealtimeFactory(() => socket);
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
});
afterEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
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
  violationCount: 1,
  proctoring: { enabled: true, fullscreen: false, camera: 'bat_buoc_may_tinh' },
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
const NOTICE: ViolationNotice = {
  attemptId: 'bai1',
  violationId: 'vp1',
  type: '02',
  level: 2,
  count: 2,
  reason: 'Có nhiều người trước camera',
  at: '2026-12-01T01:13:00.000Z',
};
const LINK = { url: '/api/evidence/vp1/image?exp=1&sig=s', expiresAt: '2026-12-01T01:23:00.000Z' };

function open(attempt: Partial<AttemptView> = {}, routes = {}) {
  const api = mockApi({
    'GET /api/me': makeMe(),
    'GET /api/attempts/bai1': { ...ATTEMPT, ...attempt },
    'POST /api/attempts/bai1/violations/vp1/evidence': new Response(null, { status: 204 }),
    'PUT /api/attempts/bai1/answers': { saved: [] },
    'GET /api/evidence/vp1': LINK,
    ...routes,
  });
  renderApp('/lam-bai/bai1');
  return api;
}

describe('the photo of a violation (US-39)', () => {
  it('sends a photo of the moment for the violation the server named (criterion 1)', async () => {
    const api = open();
    await screen.findByText('Câu 1 / 1');
    act(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() =>
      expect(api.callsTo('POST /api/attempts/bai1/violations/vp1/evidence')).toHaveLength(1),
    );
  });

  it('sends no photo when the session does not use the camera', async () => {
    const api = open({ proctoring: { enabled: true, fullscreen: false, camera: 'tat' } });
    await screen.findByText('Câu 1 / 1');
    act(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(socket.sent.some((m) => m.event === 'proctor:event')).toBe(true));
    expect(api.callsTo('POST /api/attempts/bai1/violations/vp1/evidence')).toHaveLength(0);
  });

  it('shows the learner their photo in the warning, and who may see it (criterion 2)', async () => {
    open();
    await screen.findByText('Câu 1 / 1');
    act(() => socket.deliver('attempt:violation', NOTICE));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('đã chụp ảnh làm bằng chứng');
    expect(dialog).toHaveTextContent('Chỉ bạn và giảng viên xem được ảnh này.');
    expect(await screen.findByRole('img', { name: 'Ảnh bằng chứng của vi phạm' })).toHaveAttribute(
      'src',
      LINK.url,
    );
  });

  it('says nothing of a photo when the camera was off', async () => {
    open({ proctoring: { enabled: true, fullscreen: false, camera: 'tat' } });
    await screen.findByText('Câu 1 / 1');
    act(() => socket.deliver('attempt:violation', NOTICE));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).not.toHaveTextContent('bằng chứng');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('shows the photos on the stopped page (criterion 2)', async () => {
    open(
      { status: 'bi_dung', submittedAt: '2026-12-01T01:20:00.000Z', violationCount: 3 },
      {
        'GET /api/attempts/bai1/violations': {
          violations: [
            {
              id: 'vp1',
              type: '02',
              level: 4,
              reason: 'Có nhiều người trước camera',
              at: '2026-12-01T01:20:00.000Z',
              hasEvidence: true,
            },
          ],
        },
        'GET /api/attempts/bai1/result': { score: null, maxScore: null, level: 'khong' },
      },
    );
    expect(await screen.findByRole('heading', { name: 'Bài thi đã dừng' })).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'Ảnh bằng chứng của vi phạm' })).toHaveAttribute(
      'src',
      LINK.url,
    );
  });
});
