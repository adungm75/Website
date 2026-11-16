import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function fill(label: string, value: string) {
  await userEvent.setup().type(await screen.findByLabelText(label), value);
}
const click = async (name: string) =>
  userEvent.setup().click(await screen.findByRole('button', { name }));

describe('sign-up page · e-mail (US-05)', () => {
  it('signs up, asks for the mailed code and opens the start page once it is confirmed', async () => {
    const api = mockApi({
      'POST /api/auth/sign-up/email': { status: true },
      'POST /api/auth/email-otp/verify-email': () => {
        api.reply('GET /api/me', makeMe());
        return { status: true };
      },
    });
    const { router } = renderApp('/dang-ky');

    await fill('Họ và tên', 'Nguyễn Văn An');
    await fill('Email', 'an@example.com');
    await fill('Mật khẩu', 'Matkhau@123');
    await click('Đăng ký');

    expect(api.callsTo('POST /api/auth/sign-up/email')[0]!.body).toEqual({
      name: 'Nguyễn Văn An',
      email: 'an@example.com',
      password: 'Matkhau@123',
    });
    expect(await screen.findByText('an@example.com')).toBeInTheDocument();

    await fill('Mã xác minh', '482254');
    await click('Xác minh');

    await waitFor(() => expect(router.state.location.pathname).toBe('/lich-thi'));
    expect(api.callsTo('POST /api/auth/email-otp/verify-email')[0]!.body).toEqual({
      email: 'an@example.com',
      otp: '482254',
    });
  });

  it('checks the form before calling the server', async () => {
    const api = mockApi();
    renderApp('/dang-ky');

    await fill('Email', 'khong-phai-email');
    await fill('Mật khẩu', '1234567');
    await click('Đăng ký');

    expect(await screen.findByText('Vui lòng nhập họ tên.')).toBeInTheDocument();
    expect(screen.getByText('Địa chỉ email không hợp lệ.')).toBeInTheDocument();
    expect(screen.getByText('Mật khẩu cần ít nhất 8 ký tự.')).toBeInTheDocument();
    expect(api.callsTo('POST /api/auth/sign-up/email')).toHaveLength(0);
  });

  it('sends a new code on request and shows a wrong code as an error', async () => {
    const api = mockApi({
      'POST /api/auth/sign-up/email': { status: true },
      'POST /api/auth/email-otp/send-verification-otp': { success: true },
      'POST /api/auth/email-otp/verify-email': apiError(
        400,
        'INVALID_OTP',
        'Mã không đúng. Vui lòng kiểm tra lại.',
      ),
    });
    renderApp('/dang-ky');
    await fill('Họ và tên', 'Nguyễn Văn An');
    await fill('Email', 'an@example.com');
    await fill('Mật khẩu', 'Matkhau@123');
    await click('Đăng ký');

    await click('Gửi lại mã');
    expect(await screen.findByText(/Đã gửi mã mới/)).toBeInTheDocument();
    expect(api.callsTo('POST /api/auth/email-otp/send-verification-otp')[0]!.body).toEqual({
      email: 'an@example.com',
      type: 'email-verification',
    });

    await fill('Mã xác minh', '000000');
    await click('Xác minh');
    expect(await screen.findByRole('alert')).toHaveTextContent('Mã không đúng.');
  });

  it('links back to sign-in', async () => {
    mockApi();
    renderApp('/dang-ky');
    expect(await screen.findByRole('link', { name: 'Đăng nhập' })).toHaveAttribute(
      'href',
      '/dang-nhap',
    );
  });
});

describe('sign-up page · phone number (US-06)', () => {
  it('texts a code, then creates the account with name, password and that code', async () => {
    const api = mockApi({
      'POST /api/auth/phone-number/send-otp': { message: 'code sent' },
      'POST /api/phone/sign-up': () => {
        api.reply('GET /api/me', makeMe({ email: null, phoneNumber: '+84901234567' }));
        return { status: true };
      },
    });
    const { router } = renderApp('/dang-ky');

    await click('Số điện thoại');
    await fill('Họ và tên', 'Trần Thị Bình');
    await fill('Số điện thoại', '0901 234 567');
    await fill('Mật khẩu', 'Matkhau@123');
    await click('Gửi mã OTP');

    expect(api.callsTo('POST /api/auth/phone-number/send-otp')[0]!.body).toEqual({
      phoneNumber: '0901 234 567',
    });

    await fill('Mã OTP', '654321');
    await click('Hoàn tất đăng ký');

    await waitFor(() => expect(router.state.location.pathname).toBe('/lich-thi'));
    expect(api.callsTo('POST /api/phone/sign-up')[0]!.body).toEqual({
      name: 'Trần Thị Bình',
      phoneNumber: '0901 234 567',
      password: 'Matkhau@123',
      code: '654321',
    });
  });

  it('rejects something that is not a phone number before asking for a code', async () => {
    const api = mockApi();
    renderApp('/dang-ky');

    await click('Số điện thoại');
    await fill('Họ và tên', 'Trần Thị Bình');
    await fill('Số điện thoại', '12345');
    await fill('Mật khẩu', 'Matkhau@123');
    await click('Gửi mã OTP');

    expect(await screen.findByText('Số điện thoại không hợp lệ.')).toBeInTheDocument();
    expect(api.callsTo('POST /api/auth/phone-number/send-otp')).toHaveLength(0);
  });

  it('shows the lock message of the server after too many wrong codes', async () => {
    mockApi({
      'POST /api/auth/phone-number/send-otp': { message: 'code sent' },
      'POST /api/phone/sign-up': apiError(
        429,
        'RATE_LIMITED',
        'Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.',
      ),
    });
    renderApp('/dang-ky');
    await click('Số điện thoại');
    await fill('Họ và tên', 'Trần Thị Bình');
    await fill('Số điện thoại', '0901234567');
    await fill('Mật khẩu', 'Matkhau@123');
    await click('Gửi mã OTP');
    await fill('Mã OTP', '000000');
    await click('Hoàn tất đăng ký');

    expect(await screen.findByRole('alert')).toHaveTextContent('thử lại sau 15 phút');
  });
});
