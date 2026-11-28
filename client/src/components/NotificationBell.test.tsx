import { NOTIFICATION_EVENT, type NotificationView } from '@app/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeRealtime, setRealtimeFactory } from '@/lib/realtime';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const LEARNER = makeMe();
const notice = (id: string, extra: Partial<NotificationView> = {}): NotificationView => ({
  id,
  type: 'session.assigned',
  title: 'Có ca thi mới',
  body: 'Ca "Giữa kì" mở lúc 08:00 · 01/12/2026.',
  link: '/lich-thi',
  read: false,
  createdAt: '2026-11-28T03:00:00.000Z',
  ...extra,
});

describe('notification bell (US-24)', () => {
  it('shows a dot while something is unread, and clears it once all are read', async () => {
    let unread = 1;
    const api = mockApi({
      'GET /api/me': LEARNER,
      'GET /api/notifications': () => ({
        items: [notice('n1', { read: unread === 0 })],
        unread,
      }),
      'POST /api/notifications/read': () => {
        unread = 0;
        return new Response(null, { status: 204 });
      },
    });
    renderApp('/lich-thi');
    const click = userEvent.setup();

    const bell = await screen.findByRole('button', { name: 'Thông báo, 1 chưa đọc' });
    expect(screen.getByTestId('unread-dot')).toBeInTheDocument();
    await click.click(bell);
    const panel = screen.getByRole('dialog', { name: 'Thông báo' });
    expect(within(panel).getByText('Có ca thi mới')).toBeInTheDocument();
    await click.click(within(panel).getByRole('button', { name: 'Đánh dấu đã đọc hết' }));

    await waitFor(() => expect(screen.queryByTestId('unread-dot')).toBeNull());
    expect(api.callsTo('POST /api/notifications/read')[0]?.body).toEqual({});
  });

  it('adds a notification pushed by the server without reloading (criterion 1)', async () => {
    const socket = new FakeRealtime();
    setRealtimeFactory(() => socket);
    mockApi({
      'GET /api/me': makeMe({ role: 'nguoi_day' }),
      'GET /api/notifications': { items: [], unread: 0 },
    });
    renderApp('/gv');
    const click = userEvent.setup();

    expect(await screen.findByRole('button', { name: 'Thông báo' })).toBeInTheDocument();
    expect(screen.queryByTestId('unread-dot')).toBeNull();
    act(() => socket.deliver(NOTIFICATION_EVENT, notice('n9', { title: 'Sắp mở' })));
    expect(await screen.findByTestId('unread-dot')).toBeInTheDocument();
    // The same event twice adds it once.
    act(() => socket.deliver(NOTIFICATION_EVENT, notice('n9', { title: 'Sắp mở' })));
    await click.click(screen.getByRole('button', { name: 'Thông báo, 1 chưa đọc' }));
    expect(within(screen.getByRole('dialog')).getAllByText('Sắp mở')).toHaveLength(1);
  });

  it('marks one notification read when it is opened', async () => {
    const api = mockApi({
      'GET /api/me': LEARNER,
      'GET /api/notifications': { items: [notice('n1')], unread: 1 },
      'POST /api/notifications/read': new Response(null, { status: 204 }),
    });
    renderApp('/lop');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('button', { name: 'Thông báo, 1 chưa đọc' }));
    await click.click(
      within(screen.getByRole('dialog')).getByRole('link', { name: /Có ca thi mới/ }),
    );
    await waitFor(() =>
      expect(api.callsTo('POST /api/notifications/read')[0]?.body).toEqual({ ids: ['n1'] }),
    );
  });

  it('offers a retry when the list cannot be loaded', async () => {
    let fail = true;
    mockApi({
      'GET /api/me': LEARNER,
      'GET /api/notifications': () =>
        fail
          ? apiError(500, 'INTERNAL_ERROR', 'Đã có lỗi xảy ra ở máy chủ.')
          : { items: [notice('n1')], unread: 1 },
    });
    renderApp('/lich-thi');
    const click = userEvent.setup();
    await click.click(await screen.findByRole('button', { name: 'Thông báo' }));
    const panel = screen.getByRole('dialog');
    expect(await within(panel).findByText('Đã có lỗi xảy ra ở máy chủ.')).toBeInTheDocument();
    fail = false;
    await click.click(within(panel).getByRole('button', { name: 'Thử lại' }));
    expect(await within(panel).findByText('Có ca thi mới')).toBeInTheDocument();
  });
});
