import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from '@/lib/browser';
import { apiError, DEFAULT_CONFIG, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const identifier = () => screen.findByLabelText('Email hoặc số điện thoại');
const password = () => screen.getByLabelText('Mật khẩu');
const submit = () => screen.getByRole('button', { name: 'Đăng nhập' });

async function fillAndSubmit(id: string, secret: string) {
  const user = userEvent.setup();
  await user.type(await identifier(), id);
  await user.type(password(), secret);
  await user.click(submit());
  return user;
}

/** An API where signing in succeeds: from then on `/api/me` answers the user. */
function signInSucceeds(endpoint: string, me = makeMe()) {
  const api = mockApi({
    [endpoint]: () => {
      api.reply('GET /api/me', me);
      return { token: 't' };
    },
  });
  return api;
}

describe('sign-in page (C1)', () => {
  it('signs in with e-mail and password and opens the start page of the role', async () => {
    const api = signInSucceeds('POST /api/auth/sign-in/email');
    const { router } = renderApp('/dang-nhap');

    await fillAndSubmit('an@example.com', 'Matkhau@123');

    await waitFor(() => expect(router.state.location.pathname).toBe('/lich-thi'));
    expect(api.callsTo('POST /api/auth/sign-in/email')[0]!.body).toEqual({
      email: 'an@example.com',
      password: 'Matkhau@123',
    });
  });

  it('signs in with a phone number through the phone endpoint', async () => {
    const api = signInSucceeds(
      'POST /api/auth/sign-in/phone-number',
      makeMe({ role: 'nguoi_day' }),
    );
    const { router } = renderApp('/dang-nhap');

    await fillAndSubmit('0901 234 567', 'Matkhau@123');

    await waitFor(() => expect(router.state.location.pathname).toBe('/gv'));
    expect(api.callsTo('POST /api/auth/sign-in/phone-number')[0]!.body).toEqual({
      phoneNumber: '0901 234 567',
      password: 'Matkhau@123',
    });
  });

  it('returns to the page the visitor first asked for', async () => {
    signInSucceeds('POST /api/auth/sign-in/email');
    const { router } = renderApp('/dang-nhap?next=%2Fket-qua');
    await fillAndSubmit('an@example.com', 'Matkhau@123');
    await waitFor(() => expect(router.state.location.pathname).toBe('/ket-qua'));
  });

  it('never follows a next parameter that points to another site', async () => {
    signInSucceeds('POST /api/auth/sign-in/email');
    const { router } = renderApp('/dang-nhap?next=%2F%2Fevil.example%2Fx');
    await fillAndSubmit('an@example.com', 'Matkhau@123');
    await waitFor(() => expect(router.state.location.pathname).toBe('/lich-thi'));
  });

  it('shows the message of the server when the password is wrong', async () => {
    mockApi({
      'POST /api/auth/sign-in/email': apiError(
        401,
        'INVALID_EMAIL_OR_PASSWORD',
        'Email hoặc mật khẩu không đúng.',
      ),
    });
    const { router } = renderApp('/dang-nhap');

    await fillAndSubmit('an@example.com', 'sai-mat-khau');

    expect(await screen.findByRole('alert')).toHaveTextContent('Email hoặc mật khẩu không đúng.');
    expect(router.state.location.pathname).toBe('/dang-nhap');
  });

  it('asks for both fields before calling the server', async () => {
    const api = mockApi();
    renderApp('/dang-nhap');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Đăng nhập' }));

    expect(await screen.findByText('Vui lòng nhập email hoặc số điện thoại.')).toBeInTheDocument();
    expect(screen.getByText('Vui lòng nhập mật khẩu.')).toBeInTheDocument();
    expect(api.callsTo('POST /api/auth/sign-in/email')).toHaveLength(0);
  });

  it('asks for the mailed code when the address is not verified yet, then signs in', async () => {
    const api = mockApi({
      'POST /api/auth/sign-in/email': apiError(
        403,
        'EMAIL_NOT_VERIFIED',
        'Email chưa được xác minh. Hãy nhập mã vừa được gửi tới email của bạn.',
      ),
      'POST /api/auth/email-otp/verify-email': () => {
        api.reply('GET /api/me', makeMe());
        return { status: true };
      },
    });
    const { router } = renderApp('/dang-nhap');
    const user = await fillAndSubmit('an@example.com', 'Matkhau@123');

    await user.type(await screen.findByLabelText('Mã xác minh'), '482254');
    await user.click(screen.getByRole('button', { name: 'Xác minh' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/lich-thi'));
    expect(api.callsTo('POST /api/auth/email-otp/verify-email')[0]!.body).toEqual({
      email: 'an@example.com',
      otp: '482254',
    });
  });

  it('links to sign-up and to password reset', async () => {
    mockApi();
    renderApp('/dang-nhap');
    expect(await screen.findByRole('link', { name: 'Quên mật khẩu?' })).toHaveAttribute(
      'href',
      '/quen-mat-khau',
    );
    expect(screen.getByRole('link', { name: 'Đăng ký' })).toHaveAttribute('href', '/dang-ky');
  });
});

describe('sign-in page · Google and Microsoft (US-07)', () => {
  it('shows no external button when none is configured', async () => {
    mockApi();
    renderApp('/dang-nhap');
    await identifier();
    expect(screen.queryByRole('button', { name: /Google|Microsoft/ })).toBeNull();
  });

  it('puts Google first and shows no Microsoft button at a high school', async () => {
    mockApi({
      'GET /api/config': {
        ...DEFAULT_CONFIG,
        schoolType: 'pho_thong',
        signInMethods: ['google', 'email', 'phone'],
      },
    });
    renderApp('/dang-nhap');

    const google = await screen.findByRole('button', { name: 'Đăng nhập bằng Google' });
    expect(screen.queryByRole('button', { name: /Microsoft/ })).toBeNull();
    // Google comes before the password form in the page.
    expect(
      google.compareDocumentPosition(await identifier()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('lists the school Microsoft account before Google at a university', async () => {
    mockApi({
      'GET /api/config': {
        ...DEFAULT_CONFIG,
        signInMethods: ['microsoft', 'google', 'email', 'phone'],
      },
    });
    renderApp('/dang-nhap');
    await screen.findByRole('button', { name: 'Đăng nhập bằng Google' });
    const names = screen
      .getAllByRole('button', { name: /Google|Microsoft/ })
      .map((button) => button.textContent);
    expect(names).toEqual(['Đăng nhập bằng Microsoft của trường', 'Đăng nhập bằng Google']);
  });

  it('sends the browser to the address the server answers', async () => {
    const redirect = vi.spyOn(browser, 'redirect').mockImplementation(() => {});
    const api = mockApi({
      'GET /api/config': { ...DEFAULT_CONFIG, signInMethods: ['google', 'email', 'phone'] },
      'POST /api/auth/sign-in/social': { url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' },
    });
    renderApp('/dang-nhap?next=%2Fket-qua');

    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Đăng nhập bằng Google' }));

    await waitFor(() =>
      expect(redirect).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?x=1'),
    );
    expect(api.callsTo('POST /api/auth/sign-in/social')[0]!.body).toEqual({
      provider: 'google',
      callbackURL: '/ket-qua',
    });
  });

  it.each([
    ['tenant_not_allowed', /không thuộc trường/],
    ['account_not_linked', /chưa được xác minh/],
    ['access_denied', /đã bị hủy/],
    ['something_else', /không thành công/],
  ])('explains a sign-in that came back with error=%s', async (code, message) => {
    mockApi();
    renderApp(`/dang-nhap?error=${code}`);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });
});

describe('sign-in page · quick sign-in link (US-11)', () => {
  it('appears only when the server runs in development', async () => {
    mockApi({ 'GET /api/config': { ...DEFAULT_CONFIG, devLogin: true } });
    renderApp('/dang-nhap');
    expect(await screen.findByRole('link', { name: /Đăng nhập nhanh/ })).toHaveAttribute(
      'href',
      '/dev/dang-nhap-nhanh',
    );
  });

  it('is absent otherwise', async () => {
    mockApi();
    renderApp('/dang-nhap');
    await identifier();
    expect(screen.queryByRole('link', { name: /Đăng nhập nhanh/ })).toBeNull();
  });
});
