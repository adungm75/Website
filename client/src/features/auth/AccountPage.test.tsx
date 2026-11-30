import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONSENT_VERSION } from '@app/shared';
import { browser } from '@/lib/browser';
import { apiError, DEFAULT_CONFIG, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const HIGH_SCHOOL = { ...DEFAULT_CONFIG, schoolType: 'pho_thong' as const };
const WITH_GOOGLE = {
  ...DEFAULT_CONFIG,
  signInMethods: ['google', 'email', 'phone'] as ('google' | 'email' | 'phone')[],
};

const field = (label: string) => screen.findByLabelText(label);
const click = async (name: string) =>
  userEvent.setup().click(await screen.findByRole('button', { name }));

describe('account page (C2, US-10)', () => {
  it('shows who is signed in, worded for the kind of school', async () => {
    mockApi({
      'GET /api/me': makeMe({ code: '2310001', homeClass: '23KTMT2', birthDate: '2005-03-09' }),
    });
    renderApp('/tai-khoan');

    expect(await field('Họ và tên')).toHaveValue('Nguyễn Văn An');
    expect(screen.getByLabelText('Mã sinh viên')).toHaveValue('2310001');
    expect(screen.getByLabelText('Ngày sinh')).toHaveValue('2005-03-09');
    expect(screen.getByText('an@example.com')).toBeInTheDocument();
    expect(screen.getByText('Sinh viên')).toBeInTheDocument();
    expect(screen.getByText('Lớp sinh hoạt')).toBeInTheDocument();
  });

  it('uses high-school wording at a high school', async () => {
    mockApi({ 'GET /api/config': HIGH_SCHOOL, 'GET /api/me': makeMe({ birthDate: '2011-05-20' }) });
    renderApp('/tai-khoan');
    expect(await field('Mã học sinh')).toBeInTheDocument();
    expect(screen.getByText('Học sinh')).toBeInTheDocument();
  });

  it('saves name, birth date and code', async () => {
    const api = mockApi({
      'GET /api/me': makeMe(),
      'PATCH /api/me': ({ body }) => {
        const changed = makeMe(body as object);
        api.reply('GET /api/me', changed);
        return changed;
      },
    });
    renderApp('/tai-khoan');
    const user = userEvent.setup();

    await user.clear(await field('Họ và tên'));
    await user.type(screen.getByLabelText('Họ và tên'), 'Nguyễn Văn Ân');
    await user.type(screen.getByLabelText('Ngày sinh'), '2005-03-09');
    await user.type(screen.getByLabelText('Mã sinh viên'), '2310001');
    await click('Lưu hồ sơ');

    expect(await screen.findByText('Đã lưu hồ sơ.')).toBeInTheDocument();
    expect(api.callsTo('PATCH /api/me')[0]!.body).toEqual({
      name: 'Nguyễn Văn Ân',
      birthDate: '2005-03-09',
      code: '2310001',
    });
  });

  it('shows why a profile could not be saved', async () => {
    mockApi({
      'GET /api/me': makeMe(),
      'PATCH /api/me': apiError(409, 'CONFLICT', 'Mã số này đã được dùng cho một tài khoản khác.'),
    });
    renderApp('/tai-khoan');
    await userEvent.setup().type(await field('Mã sinh viên'), '2310001');
    await click('Lưu hồ sơ');
    expect(await screen.findByRole('alert')).toHaveTextContent('Mã số này đã được dùng');
  });

  it('does not send a profile with an empty name', async () => {
    const api = mockApi({ 'GET /api/me': makeMe() });
    renderApp('/tai-khoan');
    await userEvent.setup().clear(await field('Họ và tên'));
    await click('Lưu hồ sơ');
    expect(await screen.findByText('Vui lòng nhập họ tên.')).toBeInTheDocument();
    expect(api.callsTo('PATCH /api/me')).toHaveLength(0);
  });

  it('changes the password', async () => {
    const api = mockApi({
      'GET /api/me': makeMe(),
      'POST /api/auth/change-password': { status: true },
    });
    renderApp('/tai-khoan');
    const user = userEvent.setup();

    await user.type(await field('Mật khẩu hiện tại'), 'Matkhau@123');
    await user.type(screen.getByLabelText('Mật khẩu mới'), 'Matkhau@moi456');
    await click('Đổi mật khẩu');

    expect(await screen.findByText(/Đã đổi mật khẩu/)).toBeInTheDocument();
    expect(api.callsTo('POST /api/auth/change-password')[0]!.body).toEqual({
      currentPassword: 'Matkhau@123',
      newPassword: 'Matkhau@moi456',
      revokeOtherSessions: true,
    });
  });

  it('shows the answer of the server when the current password is wrong', async () => {
    mockApi({
      'GET /api/me': makeMe(),
      'POST /api/auth/change-password': apiError(
        400,
        'INVALID_PASSWORD',
        'Mật khẩu hiện tại không đúng.',
      ),
    });
    renderApp('/tai-khoan');
    const user = userEvent.setup();
    await user.type(await field('Mật khẩu hiện tại'), 'sai-mat-khau');
    await user.type(screen.getByLabelText('Mật khẩu mới'), 'Matkhau@moi456');
    await click('Đổi mật khẩu');
    expect(await screen.findByRole('alert')).toHaveTextContent('Mật khẩu hiện tại không đúng.');
  });

  it('has no password form for an account that only signs in through Google', async () => {
    mockApi({
      'GET /api/config': WITH_GOOGLE,
      'GET /api/me': makeMe({ hasPassword: false, linkedProviders: ['google'] }),
    });
    renderApp('/tai-khoan');
    expect(await screen.findByText(/không có mật khẩu riêng/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Mật khẩu hiện tại')).toBeNull();
    expect(screen.getByText(/Đã liên kết/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Liên kết Google' })).toBeNull();
  });

  it('links Google by sending the browser to the address the server answers', async () => {
    const redirect = vi.spyOn(browser, 'redirect').mockImplementation(() => {});
    const api = mockApi({
      'GET /api/config': WITH_GOOGLE,
      'GET /api/me': makeMe(),
      'POST /api/auth/link-social': { url: 'https://accounts.google.com/link' },
    });
    renderApp('/tai-khoan');

    await click('Liên kết Google');

    await waitFor(() => expect(redirect).toHaveBeenCalledWith('https://accounts.google.com/link'));
    expect(api.callsTo('POST /api/auth/link-social')[0]!.body).toEqual({
      provider: 'google',
      callbackURL: '/tai-khoan',
    });
  });

  it('signs out and reloads the sign-in page', async () => {
    const redirect = vi.spyOn(browser, 'redirect').mockImplementation(() => {});
    const api = mockApi({ 'GET /api/me': makeMe(), 'POST /api/auth/sign-out': { success: true } });
    renderApp('/tai-khoan');

    await click('Đăng xuất');

    await waitFor(() => expect(redirect).toHaveBeenCalledWith('/dang-nhap'));
    expect(api.callsTo('POST /api/auth/sign-out')).toHaveLength(1);
  });
});

describe('complete-profile page (US-11)', () => {
  const NEEDS = { 'GET /api/config': HIGH_SCHOOL, 'GET /api/me': makeMe({ needsBirthDate: true }) };

  it('saves the birth date and moves on to the start page', async () => {
    const api = mockApi({
      ...NEEDS,
      'PATCH /api/me': () => {
        const complete = makeMe({ birthDate: '2011-05-20' });
        api.reply('GET /api/me', complete);
        return complete;
      },
    });
    const { router } = renderApp('/hoan-tat-ho-so');

    await userEvent.setup().type(await field('Ngày sinh'), '2011-05-20');
    await click('Tiếp tục');

    await waitFor(() => expect(router.state.location.pathname).toBe('/lich-thi'));
    expect(api.callsTo('PATCH /api/me')[0]!.body).toEqual({ birthDate: '2011-05-20' });
  });

  it('sends the optional learner code when it is given', async () => {
    const api = mockApi({ ...NEEDS, 'PATCH /api/me': makeMe({ needsBirthDate: true }) });
    renderApp('/hoan-tat-ho-so');
    const user = userEvent.setup();

    await user.type(await field('Ngày sinh'), '2011-05-20');
    await user.type(screen.getByLabelText('Mã học sinh (không bắt buộc)'), '10A1-07');
    await click('Tiếp tục');

    await waitFor(() => expect(api.callsTo('PATCH /api/me')).toHaveLength(1));
    expect(api.callsTo('PATCH /api/me')[0]!.body).toEqual({
      birthDate: '2011-05-20',
      code: '10A1-07',
    });
  });

  it('insists on the birth date', async () => {
    const api = mockApi(NEEDS);
    renderApp('/hoan-tat-ho-so');
    await click('Tiếp tục');
    expect(await screen.findByText('Vui lòng nhập ngày sinh.')).toBeInTheDocument();
    expect(api.callsTo('PATCH /api/me')).toHaveLength(0);
  });

  it('offers a way out for someone signed in to the wrong account', async () => {
    mockApi(NEEDS);
    renderApp('/hoan-tat-ho-so');
    expect(await screen.findByRole('button', { name: 'Đăng xuất' })).toBeInTheDocument();
  });
});

describe('quick sign-in page for development (US-11)', () => {
  it('signs in as the chosen sample account and opens its start page', async () => {
    const api = mockApi({
      'POST /api/auth/sign-in/email': () => {
        api.reply('GET /api/me', makeMe({ role: 'quan_tri', email: 'admin@demo.local' }));
        return { token: 't' };
      },
      'GET /api/admin/users': { items: [], total: 0, page: 1, pageSize: 20 },
    });
    const { router } = renderApp('/dev/dang-nhap-nhanh');

    await userEvent.setup().click(await screen.findByRole('button', { name: /admin@demo\.local/ }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/qt/nguoi-dung'));
    expect(api.callsTo('POST /api/auth/sign-in/email')[0]!.body).toEqual({
      email: 'admin@demo.local',
      password: 'Demo@1234',
    });
  });

  it('lists the sample accounts of the kind of school', async () => {
    mockApi({ 'GET /api/config': HIGH_SCHOOL });
    renderApp('/dev/dang-nhap-nhanh');
    expect(await screen.findByRole('button', { name: /hs01@demo\.local/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /sv01@demo\.local/ })).toBeNull();
  });
});

describe('proctoring consent on the account page (C2, US-40)', () => {
  const STATUS = {
    version: CONSENT_VERSION,
    state: 'dong_y',
    grantedAt: '2026-11-30T01:00:00.000Z',
    withdrawnAt: null,
    parent: {
      state: 'khong_can',
      email: null,
      expiresAt: null,
      granterName: null,
      grantedAt: null,
    },
  };

  it('shows when the learner agreed, and withdraws after a confirmation (criterion 3)', async () => {
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/me/consent': STATUS,
      'POST /api/me/consent/withdraw': {
        ...STATUS,
        state: 'da_rut',
        withdrawnAt: '2026-11-30T02:00:00.000Z',
      },
    });
    renderApp('/tai-khoan');
    const section = await screen.findByRole('region', { name: 'Đồng ý giám sát' });
    expect(await within(section).findByText(/Bạn đã đồng ý lúc/)).toBeInTheDocument();

    await click('Rút lại đồng ý');
    await userEvent
      .setup()
      .click(
        within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Rút lại' }),
      );
    await waitFor(() => expect(api.callsTo('POST /api/me/consent/withdraw')).toHaveLength(1));
    expect(await within(section).findByText(/Bạn đã rút lại đồng ý lúc/)).toBeInTheDocument();
    expect(within(section).getByRole('status')).toHaveTextContent('Từ ca thi sau, camera sẽ tắt');
    expect(within(section).getByRole('button', { name: 'Đồng ý lại' })).toBeInTheDocument();
  });

  it('lets a learner who never agreed read the text and agree', async () => {
    const api = mockApi({
      'GET /api/me': makeMe(),
      'GET /api/me/consent': { ...STATUS, state: 'chua', grantedAt: null },
      'POST /api/me/consent': STATUS,
    });
    renderApp('/tai-khoan');
    const section = await screen.findByRole('region', { name: 'Đồng ý giám sát' });
    expect(await within(section).findByText(/Bạn chưa đồng ý/)).toBeInTheDocument();
    expect(section).toHaveTextContent('MediaPipe');
    await click('Tôi đồng ý');
    await waitFor(() => expect(api.callsTo('POST /api/me/consent')).toHaveLength(1));
  });

  it('is not shown to a teacher', async () => {
    mockApi({ 'GET /api/me': makeMe({ role: 'nguoi_day' }) });
    renderApp('/tai-khoan');
    expect(await field('Họ và tên')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Đồng ý giám sát' })).toBeNull();
  });
});
