import { CONSENT_VERSION, type PrepareView } from '@app/shared';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';
import type { CameraStatus } from './camera/camera-monitor';

// The camera itself is tested in camera/; here only what H3 does with its status.
const camera = vi.hoisted(() => ({
  status: { kind: 'running', faces: 1 } as CameraStatus,
  enabled: [] as boolean[],
}));
vi.mock('./camera/use-camera', () => ({
  useCamera: (_device: string, enabled: boolean) => {
    camera.enabled.push(enabled);
    return {
      status: enabled ? camera.status : null,
      stream: null,
      state: () => ({ cameraOn: enabled }),
      retry: () => undefined,
    };
  },
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
  camera.status = { kind: 'running', faces: 1 };
  camera.enabled = [];
});

Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
const LEARNER = makeMe();
const view = (extra: Partial<PrepareView> = {}): PrepareView => ({
  session: {
    id: 'ca1',
    title: 'Giữa kì',
    classroomName: 'Nhóm 01',
    subjectName: 'Công nghệ phần mềm',
    openAt: '2026-12-01T01:00:00.000Z',
    closeAt: '2026-12-01T02:00:00.000Z',
    durationMinutes: 45,
    lateFullTime: true,
    maxAttempts: 1,
    questionCount: 40,
    devices: 'ca_hai',
    proctoring: { enabled: true, camera: 'bat_buoc_may_tinh', fullscreen: true },
  },
  state: 'dang_mo',
  serverTime: '2026-12-01T01:10:00.000Z',
  device: 'may_tinh',
  attemptsUsed: 0,
  activeAttemptId: null,
  blocked: null,
  consent: {
    needed: false,
    cameraAllowed: true,
    withdrawn: false,
    parentNeeded: false,
    birthDateNeeded: false,
  },
  ...extra,
});

describe('preparing to start (H3, US-26)', () => {
  it('counts down by the server clock and turns the button on at the open time (criterion 1)', async () => {
    // The device's clock is an hour off: only the server's time counts.
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-01T02:00:00.000Z') });
    let opened = false;
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': () =>
        opened
          ? view()
          : view({ state: 'da_giao', blocked: 'chua_mo', serverTime: '2026-12-01T00:59:57.000Z' }),
    });
    renderApp('/ca-thi/ca1/chuan-bi');

    expect(await screen.findByText('00:03')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeDisabled();
    opened = true;
    await act(() => vi.advanceTimersByTimeAsync(3000));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Vào thi' })).toBeEnabled());
  });

  it('starts the attempt and opens it (criterion 2)', async () => {
    const api = mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': view(),
      'POST /api/sessions/ca1/start': Response.json(
        { attemptId: 'bai1', resumed: false },
        { status: 201 },
      ),
    });
    const { router } = renderApp('/ca-thi/ca1/chuan-bi');
    const click = userEvent.setup();

    expect(await screen.findByText('40 câu')).toBeInTheDocument();
    expect(
      screen.getByText('Bắt buộc bật camera khi làm trên máy tính, toàn màn hình bắt buộc'),
    ).toBeInTheDocument();
    await click.click(screen.getByRole('button', { name: 'Vào thi' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/lam-bai/bai1'));
    expect(api.callsTo('POST /api/sessions/ca1/start')).toHaveLength(1);
  });

  it('goes back to an attempt in progress (criterion 3)', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': view({ activeAttemptId: 'bai1', attemptsUsed: 1 }),
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    expect(await screen.findByRole('button', { name: 'Làm tiếp' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Vào thi' })).toBeNull();
  });

  it('explains why a phone cannot start a computer-only session (criterion 4)', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': view({
        device: 'dien_thoai',
        blocked: 'sai_thiet_bi',
        session: { ...view().session, devices: 'chi_may_tinh' },
      }),
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    expect(await screen.findByText(/chỉ làm được trên máy tính/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeDisabled();
  });

  it('shows the refusal of the server and the new state (criterion 5)', async () => {
    let used = 0;
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': () =>
        used ? view({ attemptsUsed: 1, blocked: 'het_luot' }) : view(),
      'POST /api/sessions/ca1/start': () => {
        used = 1;
        return apiError(409, 'START_BLOCKED', 'Bạn đã dùng hết số lần làm của ca thi này.', {
          reason: 'het_luot',
        });
      },
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('button', { name: 'Vào thi' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('hết số lần làm');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Vào thi' })).toBeDisabled());
  });

  it('says when the learner is not in the class', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': apiError(
        403,
        'FORBIDDEN',
        'Bạn không thuộc lớp của ca thi này.',
      ),
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    expect(await screen.findByText('Bạn không thuộc lớp của ca thi này.')).toBeInTheDocument();
  });
});

describe('checking the camera on H3 (US-38 criterion 3)', () => {
  it('opens the camera when the session requires it on a computer, and shows the faces seen', async () => {
    mockApi({ 'GET /api/me': LEARNER, 'GET /api/sessions/ca1/prepare': view() });
    renderApp('/ca-thi/ca1/chuan-bi');

    expect(await screen.findByRole('heading', { name: 'Kiểm tra camera' })).toBeInTheDocument();
    expect(screen.getByText('Thấy 1 khuôn mặt')).toBeInTheDocument();
    expect(
      screen.getByText('Hình chỉ được xử lý trên máy này; hệ thống chỉ lưu ảnh khi có vi phạm.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeEnabled();
  });

  it('keeps Vào thi off while a required camera is refused, and says how to fix it', async () => {
    camera.status = { kind: 'denied' };
    mockApi({ 'GET /api/me': LEARNER, 'GET /api/sessions/ca1/prepare': view() });
    renderApp('/ca-thi/ca1/chuan-bi');

    expect(await screen.findByText(/Bạn chưa cho phép dùng camera/)).toBeInTheDocument();
    expect(screen.getByText('Ca thi này yêu cầu bật camera trên máy tính.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeDisabled();
  });

  it('lets the learner start when the camera works but the AI cannot load', async () => {
    camera.status = { kind: 'model_failed' };
    mockApi({ 'GET /api/me': LEARNER, 'GET /api/sessions/ca1/prepare': view() });
    renderApp('/ca-thi/ca1/chuan-bi');

    expect(await screen.findByText(/AI camera không chạy được/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeEnabled();
  });

  it('leaves an optional camera to the learner, and remembers the choice for the exam page', async () => {
    const optional = view();
    optional.session.proctoring.camera = 'tuy_chon';
    mockApi({ 'GET /api/me': LEARNER, 'GET /api/sessions/ca1/prepare': optional });
    renderApp('/ca-thi/ca1/chuan-bi');
    const click = userEvent.setup();

    await click.click(await screen.findByRole('button', { name: 'Bật camera' }));
    expect(screen.getByText('Thấy 1 khuôn mặt')).toBeInTheDocument();
    expect(window.sessionStorage.getItem('camera-choice:ca1')).toBe('on');
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeEnabled();

    await click.click(screen.getByRole('button', { name: 'Tắt camera' }));
    expect(window.sessionStorage.getItem('camera-choice:ca1')).toBeNull();
    expect(screen.getByRole('button', { name: 'Bật camera' })).toBeInTheDocument();
  });

  it('a phone may turn on the camera a computer must use', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': view({ device: 'dien_thoai' }),
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    expect(await screen.findByRole('button', { name: 'Bật camera' })).toBeInTheDocument();
    expect(camera.enabled).not.toContain(true);
  });

  it('does not open the camera once the learner can no longer start', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': view({ state: 'dong_vao_thi', blocked: 'da_dong' }),
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    expect(await screen.findByText('40 câu')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Kiểm tra camera' })).not.toBeInTheDocument();
    expect(camera.enabled).not.toContain(true);
  });

  it('shows no camera check when the session does not use the camera', async () => {
    const off = view();
    off.session.proctoring.camera = 'tat';
    mockApi({ 'GET /api/me': LEARNER, 'GET /api/sessions/ca1/prepare': off });
    renderApp('/ca-thi/ca1/chuan-bi');
    expect(await screen.findByText('40 câu')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Kiểm tra camera' })).not.toBeInTheDocument();
    expect(camera.enabled).not.toContain(true);
  });
});

describe('consent before the exam (US-40)', () => {
  it('shows what the learner agrees to and keeps Vào thi off until they agree (criterion 1)', async () => {
    let agreed = false;
    const api = mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': () =>
        view({
          consent: {
            needed: !agreed,
            cameraAllowed: agreed,
            withdrawn: false,
            parentNeeded: false,
            birthDateNeeded: false,
          },
        }),
      'POST /api/me/consent': () => {
        agreed = true;
        return {
          version: CONSENT_VERSION,
          state: 'dong_y',
          grantedAt: null,
          withdrawnAt: null,
        };
      },
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    const click = userEvent.setup();

    const consent = await screen.findByRole('region', { name: 'Đồng ý giám sát' });
    expect(consent).toHaveTextContent('Mục đích');
    expect(consent).toHaveTextContent('Thời hạn lưu');
    expect(consent).toHaveTextContent('MediaPipe');
    expect(consent).toHaveTextContent('Giảng viên của lớp và chính bạn');
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeDisabled();
    expect(screen.queryByRole('heading', { name: 'Kiểm tra camera' })).toBeNull();

    await click.click(screen.getByRole('button', { name: 'Tôi đồng ý' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Vào thi' })).toBeEnabled());
    expect(api.callsTo('POST /api/me/consent')[0]!.body).toEqual({ version: CONSENT_VERSION });
    expect(screen.getByRole('heading', { name: 'Kiểm tra camera' })).toBeInTheDocument();
  });

  it('refusing keeps the learner out and says to contact the teacher (criterion 2)', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': view({
        consent: {
          needed: true,
          cameraAllowed: false,
          withdrawn: false,
          parentNeeded: false,
          birthDateNeeded: false,
        },
      }),
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    const click = userEvent.setup();

    await click.click(await screen.findByRole('button', { name: 'Không đồng ý' }));
    expect(
      screen.getByText(
        /Bạn chưa đồng ý nên không thể làm bài thi trực tuyến\. Hãy liên hệ giảng viên của lớp/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeDisabled();
    // The learner may change their mind.
    expect(screen.getByRole('button', { name: 'Đọc lại và đồng ý' })).toBeInTheDocument();
  });

  it('after a withdrawal, starts without the camera and says why (criterion 3)', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': view({
        consent: {
          needed: false,
          cameraAllowed: false,
          withdrawn: true,
          parentNeeded: false,
          birthDateNeeded: false,
        },
      }),
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    expect(await screen.findByText(/Bạn đã rút lại đồng ý dùng camera/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Kiểm tra camera' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeEnabled();
    expect(camera.enabled).not.toContain(true);
  });
});

describe('a learner under 16 (US-41)', () => {
  it('may start without a parent’s consent, with the camera off, and is offered to ask one (criterion 3)', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': view({
        consent: {
          needed: false,
          cameraAllowed: false,
          withdrawn: false,
          parentNeeded: true,
          birthDateNeeded: false,
        },
      }),
      'GET /api/me/consent': {
        version: CONSENT_VERSION,
        state: 'dong_y',
        grantedAt: '2026-11-30T01:00:00.000Z',
        withdrawnAt: null,
        parent: {
          state: 'chua_gui',
          email: null,
          expiresAt: null,
          granterName: null,
          grantedAt: null,
        },
      },
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    const parent = await screen.findByRole('region', { name: 'Đồng ý của phụ huynh' });
    expect(parent).toHaveTextContent('không dùng camera');
    expect(await screen.findByLabelText('Email của phụ huynh')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Kiểm tra camera' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeEnabled();
    expect(camera.enabled).not.toContain(true);
  });

  it('a high school learner without a birth date is sent to give it first (criterion 4)', async () => {
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/sessions/ca1/prepare': view({
        consent: {
          needed: false,
          cameraAllowed: false,
          withdrawn: false,
          parentNeeded: false,
          birthDateNeeded: true,
        },
      }),
    });
    renderApp('/ca-thi/ca1/chuan-bi');
    expect(await screen.findByRole('link', { name: 'trang Tài khoản' })).toHaveAttribute(
      'href',
      '/tai-khoan',
    );
    expect(screen.getByRole('button', { name: 'Vào thi' })).toBeDisabled();
  });
});
