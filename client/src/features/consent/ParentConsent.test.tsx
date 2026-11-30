import { CONSENT_VERSION, type ConsentStatus } from '@app/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => vi.unstubAllGlobals());

const TOKEN = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
const WAITING = {
  state: 'cho',
  learnerName: 'Nguyễn Văn An',
  expiresAt: '2026-12-07T01:00:00.000Z',
};

describe('the parent’s page /dong-y/:token (US-41 criterion 2)', () => {
  it('shows what the child agreed to and records the parent’s consent', async () => {
    let agreed = false;
    const api = mockApi({
      'POST /api/parent-consent/view': () =>
        agreed ? { ...WAITING, state: 'dong_y', expiresAt: null } : WAITING,
      'POST /api/parent-consent/agree': () => {
        agreed = true;
        return { ...WAITING, state: 'dong_y', expiresAt: null };
      },
    });
    renderApp(`/dong-y/${TOKEN}`);
    const click = userEvent.setup();

    expect(await screen.findByText('Nguyễn Văn An')).toBeInTheDocument();
    expect(screen.getByText(/MediaPipe/)).toBeInTheDocument();
    // The token goes in the body, never in a URL the server could log.
    expect(api.callsTo('POST /api/parent-consent/view')[0]).toMatchObject({
      path: '/api/parent-consent/view',
      body: { token: TOKEN },
    });

    await click.click(screen.getByRole('button', { name: 'Tôi đồng ý' }));
    expect(screen.getByText('Hãy nhập họ và tên.')).toBeInTheDocument();
    expect(screen.getByText('Hãy chọn quan hệ với học sinh.')).toBeInTheDocument();
    expect(api.callsTo('POST /api/parent-consent/agree')).toHaveLength(0);

    await click.type(screen.getByLabelText('Họ và tên phụ huynh'), 'Nguyễn Thị Mai');
    await click.click(screen.getByRole('radio', { name: 'Mẹ' }));
    await click.click(screen.getByRole('button', { name: 'Tôi đồng ý' }));
    await waitFor(() => expect(api.callsTo('POST /api/parent-consent/agree')).toHaveLength(1));
    expect(api.callsTo('POST /api/parent-consent/agree')[0]!.body).toEqual({
      token: TOKEN,
      name: 'Nguyễn Thị Mai',
      relationship: 'Mẹ',
    });
    expect(await screen.findByText(/Cảm ơn phụ huynh/)).toBeInTheDocument();
  });

  it('says when the link no longer works', async () => {
    mockApi({
      'POST /api/parent-consent/view': { state: 'het_han', learnerName: null, expiresAt: null },
    });
    renderApp(`/dong-y/${TOKEN}`);
    expect(await screen.findByText(/Liên kết này đã hết hạn/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tôi đồng ý' })).toBeNull();
  });

  it('shows the server’s reason when agreeing fails', async () => {
    mockApi({
      'POST /api/parent-consent/view': WAITING,
      'POST /api/parent-consent/agree': apiError(
        410,
        'LINK_EXPIRED',
        'Liên kết đã hết hạn hoặc không còn dùng được. Hãy nhờ học sinh gửi lại thư.',
      ),
    });
    renderApp(`/dong-y/${TOKEN}`);
    const click = userEvent.setup();
    await click.type(await screen.findByLabelText('Họ và tên phụ huynh'), 'Mai');
    await click.click(screen.getByRole('radio', { name: 'Bố' }));
    await click.click(screen.getByRole('button', { name: 'Tôi đồng ý' }));
    expect(await screen.findByText(/Hãy nhờ học sinh gửi lại thư/)).toBeInTheDocument();
  });
});

describe('the learner asks a parent (US-41 criterion 1, C2)', () => {
  const status = (parent: Partial<ConsentStatus['parent']>): ConsentStatus => ({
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
      ...parent,
    },
  });

  it('sends the parent’s e-mail and shows the link waiting', async () => {
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/me/consent': status({}),
      'POST /api/me/consent/parent': status({
        state: 'cho',
        email: 'me.an@example.com',
        expiresAt: '2026-12-07T01:00:00.000Z',
      }),
    });
    renderApp('/tai-khoan');
    const click = userEvent.setup();
    const section = await screen.findByRole('region', { name: 'Đồng ý giám sát' });
    expect(await within(section).findByText(/Bạn dưới 16 tuổi/)).toBeInTheDocument();

    await click.click(within(section).getByRole('button', { name: 'Gửi thư cho phụ huynh' }));
    expect(within(section).getByText('Email của phụ huynh không hợp lệ.')).toBeInTheDocument();

    await click.type(within(section).getByLabelText('Email của phụ huynh'), 'me.an@example.com');
    await click.click(within(section).getByRole('button', { name: 'Gửi thư cho phụ huynh' }));
    await waitFor(() => expect(api.callsTo('POST /api/me/consent/parent')).toHaveLength(1));
    expect(
      await within(section).findByText(/Đã gửi thư tới me\.an@example\.com/),
    ).toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'Gửi lại thư' })).toBeInTheDocument();
  });

  it('shows the parent’s consent once given, and nothing to send', async () => {
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/me/consent': status({
        state: 'dong_y',
        granterName: 'Nguyễn Thị Mai',
        grantedAt: '2026-11-30T03:00:00.000Z',
      }),
    });
    renderApp('/tai-khoan');
    expect(await screen.findByText(/Phụ huynh Nguyễn Thị Mai đã đồng ý lúc/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Email của phụ huynh')).toBeNull();
  });

  it('shows nothing of parents to a learner of 16 or more', async () => {
    mockApi({ 'GET /api/me': makeMe(), 'GET /api/me/consent': status({ state: 'khong_can' }) });
    renderApp('/tai-khoan');
    await screen.findByText(/Bạn đã đồng ý lúc/);
    expect(screen.queryByLabelText('Email của phụ huynh')).toBeNull();
  });
});
