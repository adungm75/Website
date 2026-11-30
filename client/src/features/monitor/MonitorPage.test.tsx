import type { MonitorLearner, MonitorSnapshot } from '@app/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRealtime, setRealtimeFactory } from '@/lib/realtime';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';
import { beep } from '@/lib/beep';

vi.mock('@/lib/beep', () => ({ beep: vi.fn(), unlockSound: vi.fn() }));

let socket: FakeRealtime;
beforeEach(() => {
  socket = new FakeRealtime();
  setRealtimeFactory(() => socket);
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const TEACHER = makeMe({ id: 'gv1', name: 'Đào Minh Tuấn', role: 'nguoi_day' });

const learner = (extra: Partial<MonitorLearner>): MonitorLearner => ({
  learnerId: 'l0',
  name: 'Người học',
  code: 'SV000',
  attemptId: 'a0',
  status: 'dang_lam',
  device: 'may_tinh',
  cameraOn: false,
  answered: 5,
  violationCount: 0,
  signalLost: false,
  lastSeenAt: '2026-12-01T03:05:00.000Z',
  startedAt: '2026-12-01T03:05:00.000Z',
  submittedAt: null,
  deadlineAt: '2026-12-01T03:50:00.000Z',
  ...extra,
});

const SNAPSHOT: MonitorSnapshot = {
  session: {
    id: 'ca1',
    title: 'Kiểm tra giữa kì',
    classroomName: 'Nhóm 01',
    openAt: '2026-12-01T03:00:00.000Z',
    closeAt: '2026-12-01T03:45:00.000Z',
    durationMinutes: 45,
    lateFullTime: true,
    state: 'dang_mo',
    camera: 'tat',
  },
  serverTime: '2026-12-01T03:20:00.000Z',
  questionCount: 10,
  learners: [
    learner({ learnerId: 'l1', attemptId: 'a1', name: 'Nguyễn Văn An', code: 'SV001' }),
    learner({
      learnerId: 'l2',
      attemptId: 'a2',
      name: 'Trần Thị Bình',
      code: 'SV002',
      violationCount: 3,
      device: 'dien_thoai',
    }),
    learner({
      learnerId: 'l3',
      attemptId: 'a3',
      name: 'Lê Văn Cường',
      code: 'SV003',
      status: 'bi_dung',
      violationCount: 3,
    }),
    learner({
      learnerId: 'l4',
      attemptId: 'a4',
      name: 'Phạm Thu Dung',
      code: 'SV004',
      status: 'da_nop',
      submittedAt: '2026-12-01T03:38:00.000Z',
    }),
    learner({
      learnerId: 'l5',
      attemptId: null,
      name: 'Hoàng Gia Em',
      code: 'SV005',
      status: 'chua_vao',
      answered: 0,
    }),
    learner({
      learnerId: 'l6',
      attemptId: 'a6',
      name: 'Vũ Hải Giang',
      code: 'SV006',
      signalLost: true,
    }),
  ],
  events: [
    {
      sessionId: 'ca1',
      kind: 'violation',
      attemptId: 'a2',
      learnerId: 'l2',
      at: '2026-12-01T03:15:00.000Z',
      type: '05',
      level: 3,
      count: 3,
      reason: 'Rời trang thi hoặc ẩn trang',
    },
  ],
};

function open(snapshot: MonitorSnapshot | Response = SNAPSHOT) {
  const api = mockApi({
    'GET /api/me': TEACHER,
    'GET /api/sessions/ca1/monitor': snapshot,
    'GET /api/push/config': { enabled: false, publicKey: null },
    'GET /api/evidence/v3': {
      url: '/api/evidence/v3/image?exp=1&sig=s',
      expiresAt: '2026-12-01T03:25:00.000Z',
    },
    'GET /api/monitor/attempts/a2/violations': {
      violations: [
        {
          id: 'v3',
          type: '05',
          reason: 'Rời trang thi hoặc ẩn trang',
          counted: true,
          level: 3,
          handling: 'chua',
          dismissReason: null,
          at: '2026-12-01T03:15:00.000Z',
          eventCount: 2,
          hasEvidence: true,
        },
        {
          id: 'v1',
          type: '04',
          reason: 'Chuyển sang tab khác',
          counted: true,
          level: 1,
          handling: 'chua',
          dismissReason: null,
          at: '2026-12-01T03:08:00.000Z',
          eventCount: 1,
          hasEvidence: false,
        },
      ],
    },
  });
  renderApp('/gv/ca-thi/ca1/giam-sat');
  return api;
}

const card = (name: RegExp) =>
  within(screen.getByRole('list', { name: 'Người học' })).getByRole('button', { name });
const cards = () =>
  within(screen.getByRole('list', { name: 'Người học' }))
    .getAllByRole('button')
    .map((card) => card.getAttribute('data-learner'));

describe('G8 · live monitor on a computer (US-34)', () => {
  it('shows the five tiles and the learners riskiest first (criterion 1)', async () => {
    open();
    expect(await screen.findByRole('heading', { name: 'Kiểm tra giữa kì' })).toBeInTheDocument();
    const tiles = screen.getByRole('list', { name: 'Tổng hợp' });
    expect(within(tiles).getByText('Đang làm').nextSibling).toHaveTextContent('3');
    expect(within(tiles).getByText('Đã nộp').nextSibling).toHaveTextContent('1');
    expect(within(tiles).getByText('Chưa vào').nextSibling).toHaveTextContent('1');
    expect(within(tiles).getByText('Bị dừng').nextSibling).toHaveTextContent('1');
    expect(within(tiles).getByText('Cần chú ý').nextSibling).toHaveTextContent('2');
    expect(cards()).toEqual(['l3', 'l2', 'l6', 'l1', 'l4', 'l5']);
    const red = card(/Trần Thị Bình/);
    expect(within(red).getByText('Báo đỏ 3/3')).toBeInTheDocument();
    expect(within(red).getByText(/SV002 · Điện thoại/)).toBeInTheDocument();
    expect(within(red).getByText('5/10')).toBeInTheDocument();
    expect(within(card(/Lê Văn Cường/)).getByText('Bị dừng · 4 vi phạm')).toBeInTheDocument();
    expect(within(card(/Vũ Hải Giang/)).getByText('Mất kết nối 15 phút')).toBeInTheDocument();
    expect(within(card(/Phạm Thu Dung/)).getByText('Đã nộp 10:38')).toBeInTheDocument();
    // The teacher joins the session's room.
    expect(socket.sent).toContainEqual({ event: 'monitor:join', payload: { sessionId: 'ca1' } });
  });

  it('updates at once when a violation comes in (criterion 2)', async () => {
    const api = open();
    await screen.findByRole('heading', { name: 'Kiểm tra giữa kì' });
    api.reply('GET /api/sessions/ca1/monitor', {
      ...SNAPSHOT,
      learners: SNAPSHOT.learners.map((row) =>
        row.learnerId === 'l1' ? { ...row, violationCount: 2 } : row,
      ),
    });
    act(() =>
      socket.deliver('monitor:event', {
        sessionId: 'ca1',
        kind: 'violation',
        attemptId: 'a1',
        learnerId: 'l1',
        at: '2026-12-01T03:21:00.000Z',
        type: '04',
        level: 2,
        count: 2,
        reason: 'Chuyển sang tab khác',
      }),
    );
    const events = screen.getByRole('list', { name: 'Sự kiện mới' });
    expect(within(events).getAllByRole('listitem')[0]).toHaveTextContent(
      /Nguyễn Văn An.*chuyển sang tab khác, chuyển sang cảnh báo 2\/3/,
    );
    await waitFor(() =>
      expect(within(card(/Nguyễn Văn An/)).getByText('Cảnh báo 2/3')).toBeInTheDocument(),
    );
  });

  it('filters by group and finds by name or code (criterion 3)', async () => {
    open();
    const click = userEvent.setup();
    await screen.findByRole('heading', { name: 'Kiểm tra giữa kì' });
    await click.click(screen.getByRole('button', { name: /^Cần chú ý/ }));
    expect(cards()).toEqual(['l2', 'l6']);
    await click.click(screen.getByRole('button', { name: /^Bị dừng/ }));
    expect(cards()).toEqual(['l3']);
    await click.click(screen.getByRole('button', { name: /^Tất cả/ }));
    await click.type(screen.getByRole('searchbox', { name: 'Tìm theo tên hoặc mã' }), 'binh');
    expect(cards()).toEqual(['l2']);
    await click.clear(screen.getByRole('searchbox', { name: 'Tìm theo tên hoặc mã' }));
    await click.type(screen.getByRole('searchbox', { name: 'Tìm theo tên hoặc mã' }), 'sv004');
    expect(cards()).toEqual(['l4']);
  });

  it('shows the selected learner’s violation log, newest first (criterion 4)', async () => {
    open();
    const click = userEvent.setup();
    await click.click(
      await screen.findByRole('list', { name: 'Người học' }).then(() => card(/Trần Thị Bình/)),
    );
    const detail = screen.getByRole('region', { name: 'Trần Thị Bình' });
    const log = await within(detail).findByRole('list', { name: 'Nhật ký vi phạm' });
    const rows = within(log).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/10:15.*Rời trang thi hoặc ẩn trang.*Báo đỏ/);
    expect(rows[1]).toHaveTextContent(/10:08.*Chuyển sang tab khác.*Nhắc nhở/);
    expect(card(/Trần Thị Bình/)).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the photo of a violation when asked (US-39)', async () => {
    open();
    const click = userEvent.setup();
    await click.click(
      await screen.findByRole('list', { name: 'Người học' }).then(() => card(/Trần Thị Bình/)),
    );
    const detail = screen.getByRole('region', { name: 'Trần Thị Bình' });
    const log = await within(detail).findByRole('list', { name: 'Nhật ký vi phạm' });
    // Only the violation with a photo offers it.
    const show = within(log).getAllByRole('button', { name: /ảnh bằng chứng/ });
    expect(show).toHaveLength(1);
    await click.click(show[0]!);
    expect(
      await within(log).findByRole('img', { name: 'Ảnh bằng chứng của vi phạm' }),
    ).toHaveAttribute('src', '/api/evidence/v3/image?exp=1&sig=s');
  });

  it('says plainly when the session belongs to another teacher (criterion 5)', async () => {
    open(apiError(403, 'FORBIDDEN', 'Bạn không có quyền với ca thi này.'));
    expect(await screen.findByText('Bạn không có quyền với ca thi này.')).toBeInTheDocument();
  });

  it('ignores an event of another session', async () => {
    open();
    await screen.findByRole('heading', { name: 'Kiểm tra giữa kì' });
    const before = within(screen.getByRole('list', { name: 'Sự kiện mới' })).getAllByRole(
      'listitem',
    ).length;
    act(() =>
      socket.deliver('monitor:event', {
        sessionId: 'other',
        kind: 'submitted',
        attemptId: 'x',
        learnerId: 'l1',
        at: '2026-12-01T03:21:00.000Z',
      }),
    );
    expect(
      within(screen.getByRole('list', { name: 'Sự kiện mới' })).getAllByRole('listitem'),
    ).toHaveLength(before);
  });
});

describe('G8 on a phone (US-35)', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  });

  it('shows four tiles, one column riskiest first and a bottom bar of three (criterion 1)', async () => {
    open();
    await screen.findByRole('heading', { name: 'Kiểm tra giữa kì' });
    const tiles = within(screen.getByRole('list', { name: 'Tổng hợp' })).getAllByRole('listitem');
    expect(tiles.map((tile) => tile.firstChild?.textContent)).toEqual([
      'Đang làm',
      'Đã nộp',
      'Bị dừng',
      'Chú ý',
    ]);
    expect(screen.getByRole('list', { name: 'Người học' })).toHaveClass('grid-cols-1');
    expect(cards()[0]).toBe('l3');
    const bar = screen.getByRole('navigation', { name: 'Giám sát' });
    expect(
      within(bar)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Người học', 'Sự kiện', 'Âm báo']);
  });

  it('opens the detail full screen with the whole log (criterion 2)', async () => {
    open();
    const click = userEvent.setup();
    await screen.findByRole('heading', { name: 'Kiểm tra giữa kì' });
    await click.click(card(/Trần Thị Bình/));
    const sheet = await screen.findByRole('dialog', { name: 'Trần Thị Bình' });
    expect(sheet).toHaveClass('h-dvh');
    expect(await within(sheet).findByRole('list', { name: 'Nhật ký vi phạm' })).toBeInTheDocument();
  });

  it('switches to the events with the bottom bar', async () => {
    open();
    const click = userEvent.setup();
    await screen.findByRole('heading', { name: 'Kiểm tra giữa kì' });
    await click.click(screen.getByRole('button', { name: 'Sự kiện' }));
    expect(screen.getByRole('list', { name: 'Sự kiện mới' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Người học' })).toBeNull();
  });
});

describe('G8 · the teacher acts on an attempt (US-36)', () => {
  it('dismisses a violation with an optional reason (criterion 1)', async () => {
    const api = open();
    const click = userEvent.setup();
    api.reply('POST /api/violations/v3/dismiss', {
      attemptId: 'a2',
      status: 'dang_lam',
      count: 2,
      deadlineAt: '2026-12-01T03:50:00.000Z',
    });
    await click.click(
      await screen.findByRole('list', { name: 'Người học' }).then(() => card(/Trần Thị Bình/)),
    );
    const detail = screen.getByRole('region', { name: 'Trần Thị Bình' });
    const log = await within(detail).findByRole('list', { name: 'Nhật ký vi phạm' });
    await click.click(within(log).getAllByRole('button', { name: /^Gỡ/ })[0]!);
    const dialog = screen.getByRole('alertdialog', { name: 'Gỡ vi phạm này?' });
    await click.type(within(dialog).getByLabelText('Lý do (không bắt buộc)'), 'Nhầm');
    await click.click(within(dialog).getByRole('button', { name: 'Gỡ vi phạm' }));
    await waitFor(() => expect(api.callsTo('POST /api/violations/v3/dismiss')).toHaveLength(1));
    expect(api.callsTo('POST /api/violations/v3/dismiss')[0]!.body).toEqual({ reason: 'Nhầm' });
  });

  it('gives extra minutes to an attempt in progress (criterion 3)', async () => {
    const api = open();
    const click = userEvent.setup();
    api.reply('POST /api/attempts/a2/extra-time', {
      attemptId: 'a2',
      status: 'dang_lam',
      count: 3,
      deadlineAt: '2026-12-01T03:55:00.000Z',
    });
    await click.click(
      await screen.findByRole('list', { name: 'Người học' }).then(() => card(/Trần Thị Bình/)),
    );
    const detail = screen.getByRole('region', { name: 'Trần Thị Bình' });
    await click.click(within(detail).getByRole('button', { name: 'Cộng 5 phút' }));
    await waitFor(() => expect(api.callsTo('POST /api/attempts/a2/extra-time')).toHaveLength(1));
    expect(api.callsTo('POST /api/attempts/a2/extra-time')[0]!.body).toEqual({ minutes: 5 });
  });

  it('reopens only a stopped attempt (criteria 2 and 4)', async () => {
    const api = open();
    const click = userEvent.setup();
    api.reply('GET /api/monitor/attempts/a3/violations', { violations: [] });
    api.reply('POST /api/attempts/a3/reopen', {
      attemptId: 'a3',
      status: 'dang_lam',
      count: 3,
      deadlineAt: '2026-12-01T04:00:00.000Z',
    });
    await click.click(
      await screen.findByRole('list', { name: 'Người học' }).then(() => card(/Trần Thị Bình/)),
    );
    expect(
      within(screen.getByRole('region', { name: 'Trần Thị Bình' })).getByRole('button', {
        name: 'Mở lại bài',
      }),
    ).toBeDisabled();

    await click.click(card(/Lê Văn Cường/));
    const detail = screen.getByRole('region', { name: 'Lê Văn Cường' });
    await click.click(within(detail).getByRole('button', { name: 'Mở lại bài' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Mở lại bài của Lê Văn Cường?' });
    await click.clear(within(dialog).getByLabelText('Cộng thêm (phút)'));
    await click.type(within(dialog).getByLabelText('Cộng thêm (phút)'), '10');
    await click.click(within(dialog).getByRole('button', { name: 'Mở lại bài' }));
    await waitFor(() => expect(api.callsTo('POST /api/attempts/a3/reopen')).toHaveLength(1));
    expect(api.callsTo('POST /api/attempts/a3/reopen')[0]!.body).toEqual({ extraMinutes: 10 });
  });
});

describe('G8 keeps working through trouble', () => {
  it('keeps the grid when a refresh fails, and offers to try again', async () => {
    const api = open();
    await screen.findByRole('heading', { name: 'Kiểm tra giữa kì' });
    api.reply('GET /api/sessions/ca1/monitor', apiError(500, 'INTERNAL', 'Lỗi máy chủ.'));
    act(() =>
      socket.deliver('monitor:event', {
        sessionId: 'ca1',
        kind: 'submitted',
        attemptId: 'a1',
        learnerId: 'l1',
        at: '2026-12-01T03:22:00.000Z',
      }),
    );
    expect(await screen.findByText(/Chưa làm mới được/, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Người học' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
  });

  it('says when it is not live, and catches up once connected again', async () => {
    const api = open();
    await screen.findByRole('heading', { name: 'Kiểm tra giữa kì' });
    act(() => socket.deliver('disconnect', 'transport close'));
    expect(screen.getByText(/Mất kết nối, đang thử lại/)).toBeInTheDocument();
    const before = api.callsTo('GET /api/sessions/ca1/monitor').length;
    act(() => socket.deliver('connect', undefined));
    expect(screen.queryByText(/Mất kết nối, đang thử lại/)).toBeNull();
    await waitFor(() =>
      expect(api.callsTo('GET /api/sessions/ca1/monitor').length).toBeGreaterThan(before),
    );
    expect(socket.sent.filter((message) => message.event === 'monitor:join')).toHaveLength(2);
  });
});

describe('G8 · sound and push (US-37)', () => {
  const redEvent = {
    sessionId: 'ca1',
    kind: 'violation',
    attemptId: 'a1',
    learnerId: 'l1',
    at: '2026-12-01T03:21:00.000Z',
    type: '04',
    level: 3,
    count: 3,
    reason: 'Chuyển sang tab khác',
  };

  it('beeps on a red alert while "Âm báo đỏ" is on, which is remembered (criterion 4)', async () => {
    vi.mocked(beep).mockClear();
    open();
    const click = userEvent.setup();
    const toggle = await screen.findByRole('button', { name: 'Âm báo đỏ' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    act(() => socket.deliver('monitor:event', redEvent));
    expect(beep).toHaveBeenCalledTimes(1);
    act(() =>
      socket.deliver('monitor:event', {
        ...redEvent,
        level: 1,
        count: 1,
        at: '2026-12-01T03:22:00.000Z',
      }),
    );
    expect(beep).toHaveBeenCalledTimes(1);

    await click.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    act(() => socket.deliver('monitor:event', { ...redEvent, at: '2026-12-01T03:23:00.000Z' }));
    expect(beep).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem('g8:sound')).toBe('off');
  });

  it('says push is off when the server has no VAPID keys, sound and in-web notices remain (criterion 2)', async () => {
    open();
    expect(await screen.findByText(/Thông báo đẩy chưa được bật trên máy chủ/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bật thông báo đẩy' })).toBeNull();
  });

  it('tells an iPhone to add the site to the home screen first (criterion 3)', async () => {
    vi.stubGlobal('navigator', {
      ...window.navigator,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
      standalone: false,
    });
    const api = open();
    api.reply('GET /api/push/config', { enabled: true, publicKey: 'BKey' });
    expect(await screen.findByText(/Thêm vào màn hình chính/)).toBeInTheDocument();
  });

  it('remembers "Âm báo đỏ" off after a reload', async () => {
    window.localStorage.setItem('g8:sound', 'off');
    open();
    expect(await screen.findByRole('button', { name: 'Âm báo đỏ' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('offers to turn push on when permission exists but this device has no subscription', async () => {
    const getSubscription = vi.fn(async () => null);
    vi.stubGlobal(
      'Notification',
      Object.assign(function Notification() {}, { permission: 'granted' }),
    );
    vi.stubGlobal('PushManager', function PushManager() {});
    Object.defineProperty(window.navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: async () => ({ pushManager: { getSubscription } }) },
    });
    const api = open();
    api.reply('GET /api/push/config', { enabled: true, publicKey: 'BKey' });
    expect(await screen.findByRole('button', { name: 'Bật thông báo đẩy' })).toBeInTheDocument();
    expect(getSubscription).toHaveBeenCalled();
    expect(screen.queryByText(/Đã bật thông báo đẩy/)).toBeNull();
  });

  it('sends an existing subscription again and offers to turn push off', async () => {
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      toJSON: () => ({
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
        keys: { p256dh: 'k', auth: 'a' },
      }),
    };
    vi.stubGlobal(
      'Notification',
      Object.assign(function Notification() {}, { permission: 'granted' }),
    );
    vi.stubGlobal('PushManager', function PushManager() {});
    Object.defineProperty(window.navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: async () => ({
          pushManager: { getSubscription: async () => subscription },
        }),
      },
    });
    const api = open();
    api.reply('GET /api/push/config', { enabled: true, publicKey: 'BKey' });
    api.reply('POST /api/push/subscriptions', new Response(null, { status: 204 }));
    expect(await screen.findByRole('button', { name: 'Tắt thông báo đẩy' })).toBeInTheDocument();
    expect(api.callsTo('POST /api/push/subscriptions')[0]!.body).toMatchObject({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
    });
  });
});
