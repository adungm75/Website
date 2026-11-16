import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, mockApi } from '@/test/api-mock';
import { renderApp } from '@/test/render';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function fill(label: string, value: string) {
  await userEvent.setup().type(await screen.findByLabelText(label), value);
}
const click = async (name: string) =>
  userEvent.setup().click(await screen.findByRole('button', { name }));

describe('forgotten password page (US-08)', () => {
  it('resets the password of an e-mail account with the mailed code', async () => {
    const api = mockApi({
      'POST /api/auth/email-otp/request-password-reset': { success: true },
      'POST /api/auth/email-otp/reset-password': { success: true },
    });
    const { router } = renderApp('/quen-mat-khau');

    await fill('Email hoặc số điện thoại', 'an@example.com');
    await click('Gửi mã');
    expect(api.callsTo('POST /api/auth/email-otp/request-password-reset')[0]!.body).toEqual({
      email: 'an@example.com',
    });
    // The page does not say whether the account exists.
    expect(await screen.findByText(/Nếu/)).toHaveTextContent('có tài khoản');

    await fill('Mã xác minh', '215421');
    await fill('Mật khẩu mới', 'Matkhau@moi456');
    await click('Đặt lại mật khẩu');

    await waitFor(() => expect(router.state.location.pathname).toBe('/dang-nhap'));
    expect(api.callsTo('POST /api/auth/email-otp/reset-password')[0]!.body).toEqual({
      email: 'an@example.com',
      otp: '215421',
      password: 'Matkhau@moi456',
    });
    expect(await screen.findByText(/Mật khẩu đã được đổi/)).toBeInTheDocument();
  });

  it('uses the phone endpoints for a phone number', async () => {
    const api = mockApi({
      'POST /api/auth/phone-number/request-password-reset': { status: true },
      'POST /api/auth/phone-number/reset-password': { status: true },
    });
    renderApp('/quen-mat-khau');

    await fill('Email hoặc số điện thoại', '0901234567');
    await click('Gửi mã');
    await fill('Mã xác minh', '111222');
    await fill('Mật khẩu mới', 'Matkhau@moi456');
    await click('Đặt lại mật khẩu');

    await waitFor(() =>
      expect(api.callsTo('POST /api/auth/phone-number/reset-password')).toHaveLength(1),
    );
    expect(api.callsTo('POST /api/auth/phone-number/request-password-reset')[0]!.body).toEqual({
      phoneNumber: '0901234567',
    });
    expect(api.callsTo('POST /api/auth/phone-number/reset-password')[0]!.body).toEqual({
      phoneNumber: '0901234567',
      otp: '111222',
      newPassword: 'Matkhau@moi456',
    });
  });

  it('checks the identifier and the new password before calling the server', async () => {
    const api = mockApi({ 'POST /api/auth/email-otp/request-password-reset': { success: true } });
    renderApp('/quen-mat-khau');

    await fill('Email hoặc số điện thoại', '12345');
    await click('Gửi mã');
    expect(await screen.findByText('Số điện thoại không hợp lệ.')).toBeInTheDocument();
    expect(api.calls.filter((call) => call.method === 'POST')).toHaveLength(0);

    await userEvent.setup().clear(screen.getByLabelText('Email hoặc số điện thoại'));
    await fill('Email hoặc số điện thoại', 'an@example.com');
    await click('Gửi mã');
    await fill('Mã xác minh', '215421');
    await fill('Mật khẩu mới', '123');
    await click('Đặt lại mật khẩu');
    expect(await screen.findByText('Mật khẩu cần ít nhất 8 ký tự.')).toBeInTheDocument();
    expect(api.callsTo('POST /api/auth/email-otp/reset-password')).toHaveLength(0);
  });

  it('shows the message of the server for a wrong code', async () => {
    mockApi({
      'POST /api/auth/email-otp/request-password-reset': { success: true },
      'POST /api/auth/email-otp/reset-password': apiError(
        400,
        'INVALID_OTP',
        'Mã không đúng. Vui lòng kiểm tra lại.',
      ),
    });
    const { router } = renderApp('/quen-mat-khau');
    await fill('Email hoặc số điện thoại', 'an@example.com');
    await click('Gửi mã');
    await fill('Mã xác minh', '000000');
    await fill('Mật khẩu mới', 'Matkhau@moi456');
    await click('Đặt lại mật khẩu');

    expect(await screen.findByRole('alert')).toHaveTextContent('Mã không đúng.');
    expect(router.state.location.pathname).toBe('/quen-mat-khau');
  });
});
