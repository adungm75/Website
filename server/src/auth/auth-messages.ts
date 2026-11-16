import type { MailMessage } from '../notify/mailer';

/** How long a mailed code stays valid; phones get the shorter default of the SMS plugin. */
export const EMAIL_CODE_TTL_SECONDS = 10 * 60;
export const SMS_CODE_TTL_SECONDS = 5 * 60;

const minutes = (seconds: number) => Math.round(seconds / 60);

export function verificationEmail(systemName: string, to: string, code: string): MailMessage {
  return {
    to,
    subject: `[${systemName}] Mã xác minh email`,
    text: [
      'Xin chào,',
      '',
      `Mã xác minh email của bạn là: ${code}`,
      '',
      `Mã có hiệu lực trong ${minutes(EMAIL_CODE_TTL_SECONDS)} phút. Nếu bạn không đăng ký tài khoản, hãy bỏ qua thư này.`,
      '',
      systemName,
    ].join('\n'),
  };
}

export function passwordResetEmail(systemName: string, to: string, code: string): MailMessage {
  return {
    to,
    subject: `[${systemName}] Mã đặt lại mật khẩu`,
    text: [
      'Xin chào,',
      '',
      `Mã đặt lại mật khẩu của bạn là: ${code}`,
      '',
      `Mã có hiệu lực trong ${minutes(EMAIL_CODE_TTL_SECONDS)} phút và chỉ dùng được một lần. Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua thư này; mật khẩu của bạn không thay đổi.`,
      '',
      systemName,
    ].join('\n'),
  };
}

/** Sent to the owner when somebody signs up again with an address that already has an account. */
export function existingAccountEmail(systemName: string, to: string): MailMessage {
  return {
    to,
    subject: `[${systemName}] Có người vừa đăng ký bằng email của bạn`,
    text: [
      'Xin chào,',
      '',
      'Vừa có một yêu cầu đăng ký tài khoản bằng địa chỉ email này, nhưng email đã có tài khoản.',
      'Nếu đó là bạn: hãy đăng nhập, hoặc dùng "Quên mật khẩu" nếu bạn không nhớ mật khẩu.',
      'Nếu không phải bạn: không cần làm gì, tài khoản của bạn không thay đổi.',
      '',
      systemName,
    ].join('\n'),
  };
}

export function otpSms(systemName: string, code: string): string {
  return `${systemName}: mã xác minh của bạn là ${code}, có hiệu lực ${minutes(SMS_CODE_TTL_SECONDS)} phút.`;
}

export function passwordResetSms(systemName: string, code: string): string {
  return `${systemName}: mã đặt lại mật khẩu của bạn là ${code}, có hiệu lực ${minutes(SMS_CODE_TTL_SECONDS)} phút.`;
}
