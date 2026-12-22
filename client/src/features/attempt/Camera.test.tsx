import type { AttemptView, CameraType } from '@app/shared';
import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRealtime, setRealtimeFactory } from '@/lib/realtime';
import { makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';
import type { CameraStatus } from './camera/camera-monitor';

// The camera itself is tested in camera/; here only what the exam page does with it.
const camera = vi.hoisted(() => ({
  status: { kind: 'running', faces: 1 } as CameraStatus,
  enabled: [] as boolean[],
  report: undefined as undefined | ((type: CameraType) => void),
}));
vi.mock('./camera/use-camera', () => ({
  useCamera: (_device: string, enabled: boolean, onViolation?: (type: CameraType) => void) => {
    camera.enabled.push(enabled);
    camera.report = onViolation;
    return {
      status: enabled ? camera.status : null,
      stream: null,
      state: () => (enabled ? { cameraOn: true, faces: 1 } : { cameraOn: false }),
      snapshot: () => null,
      retry: () => undefined,
    };
  },
}));

let socket: FakeRealtime;
beforeEach(() => {
  socket = new FakeRealtime();
  setRealtimeFactory(() => socket);
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
});
afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  camera.status = { kind: 'running', faces: 1 };
  camera.enabled = [];
  camera.report = undefined;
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

function open(attempt: Partial<AttemptView> = {}) {
  mockApi({ 'GET /api/me': makeMe(), 'GET /api/attempts/bai1': { ...ATTEMPT, ...attempt } });
  renderApp('/lam-bai/bai1');
}
const sent = (event: string) => socket.sent.filter((message) => message.event === event);
const withCamera = (mode: AttemptView['proctoring']['camera']) => ({
  proctoring: { enabled: true, fullscreen: false, camera: mode },
});

describe('the camera on the exam page (US-38)', () => {
  it('runs a required camera on a computer and shows its card (section 10.5)', async () => {
    open();
    expect(await screen.findByRole('heading', { name: 'Camera' })).toBeInTheDocument();
    expect(screen.getByText('Thấy 1 khuôn mặt')).toBeInTheDocument();
    expect(
      screen.getByText('Hình chỉ được xử lý trên máy này; hệ thống chỉ lưu ảnh khi có vi phạm.'),
    ).toBeInTheDocument();
    expect(camera.enabled).toContain(true);
  });

  it('sends what the camera reports to the server, like a browser event (criterion 1)', async () => {
    open();
    await screen.findByText('Câu 1 / 1');
    act(() => camera.report?.('01'));
    expect(sent('proctor:event').map((message) => message.payload)).toEqual([
      { attemptId: 'bai1', tab: expect.any(String), type: '01', at: expect.any(String) },
    ]);
  });

  it('shows one phone warning as soon as the server counts the event', async () => {
    open({ proctoring: { ...ATTEMPT.proctoring, phoneDetection: true } });
    await screen.findByText('Câu 1 / 1');
    act(() => camera.report?.('11'));
    expect(screen.getByTestId('notice')).toBeEmptyDOMElement();
    expect(screen.getByTestId('warning-chip')).toHaveTextContent('0/3');
    expect(sent('proctor:event')[0]?.payload).toMatchObject({ type: '11' });
    act(() =>
      socket.deliver('attempt:violation', {
        attemptId: 'bai1',
        violationId: 'v1',
        type: '11',
        level: 1,
        count: 1,
        reason: 'Phát hiện điện thoại trong khung hình',
        at: ATTEMPT.serverTime,
      }),
    );
    expect(screen.getByTestId('warning-chip')).toHaveTextContent('1/3');
    expect(screen.getByText(/điện thoại.*nhắc nhở 1\/3/)).toBeInTheDocument();
  });
  it('says in the heartbeat whether the camera is on and the faces it sees', async () => {
    open();
    await screen.findByText('Câu 1 / 1');
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(sent('attempt:heartbeat').at(-1)!.payload).toMatchObject({
      attemptId: 'bai1',
      cameraOn: true,
      faces: 1,
    });
  });

  it('leaves an optional camera off unless the learner turned it on at H3', async () => {
    open(withCamera('tuy_chon'));
    await screen.findByText('Câu 1 / 1');
    expect(camera.enabled).not.toContain(true);
    expect(screen.queryByRole('heading', { name: 'Camera' })).toBeNull();
  });

  it('runs an optional camera the learner turned on at H3', async () => {
    window.sessionStorage.setItem('camera-choice:ca1', 'on');
    open(withCamera('tuy_chon'));
    expect(await screen.findByRole('heading', { name: 'Camera' })).toBeInTheDocument();
    expect(camera.enabled).toContain(true);
  });

  it('never runs the camera when the session turns it off', async () => {
    open(withCamera('tat'));
    await screen.findByText('Câu 1 / 1');
    expect(camera.enabled).not.toContain(true);
    expect(sent('attempt:heartbeat')[0]!.payload).toMatchObject({ attemptId: 'bai1' });
  });

  it('on a phone, says it in one line under the question (section 10.6)', async () => {
    window.sessionStorage.setItem('camera-choice:ca1', 'on');
    open({ device: 'dien_thoai', ...withCamera('tuy_chon') });
    expect(
      await screen.findByText('Camera đang bật · thấy 1 khuôn mặt · ảnh chỉ lưu khi có vi phạm'),
    ).toBeInTheDocument();
  });

  it('on a phone, says when the AI cannot run', async () => {
    camera.status = { kind: 'model_failed' };
    window.sessionStorage.setItem('camera-choice:ca1', 'on');
    open({ device: 'dien_thoai', ...withCamera('tuy_chon') });
    expect(
      await screen.findByText(
        'Camera đang bật · AI camera không chạy · ảnh chỉ lưu khi có vi phạm',
      ),
    ).toBeInTheDocument();
  });

  it('offers to ask for the camera again when it was refused or unplugged', async () => {
    camera.status = { kind: 'stopped' };
    open();
    expect(await screen.findByText('Camera đã tắt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
  });

  it('on a phone without the camera, says it is off', async () => {
    open({ device: 'dien_thoai', ...withCamera('tuy_chon') });
    expect(await screen.findByText('Camera tắt')).toBeInTheDocument();
  });
});
