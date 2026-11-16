import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, type CommonErrorCode } from '@app/shared';
import { AppError } from '../common/errors';

/**
 * Better Auth answers errors as `{ code, message }` with English messages. The API contract is
 * `{ error: { code, message } }` with a Vietnamese message (section 9), so every failure that
 * a person can run into is translated here. The code is kept: the web app branches on it
 * (for example `EMAIL_NOT_VERIFIED` opens the "enter your code" step).
 */
const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'Email hoặc mật khẩu không đúng.',
  INVALID_PHONE_NUMBER_OR_PASSWORD: 'Số điện thoại hoặc mật khẩu không đúng.',
  EMAIL_NOT_VERIFIED: 'Email chưa được xác minh. Hãy nhập mã vừa được gửi tới email của bạn.',
  PHONE_NUMBER_NOT_VERIFIED: 'Số điện thoại chưa được xác minh.',
  INVALID_OTP: 'Mã không đúng. Vui lòng kiểm tra lại.',
  OTP_EXPIRED: 'Mã đã hết hạn. Hãy yêu cầu mã mới.',
  OTP_NOT_FOUND: 'Mã đã hết hạn hoặc chưa được gửi. Hãy yêu cầu mã mới.',
  TOO_MANY_ATTEMPTS: 'Bạn đã nhập sai mã quá nhiều lần. Hãy yêu cầu mã mới.',
  INVALID_PASSWORD: 'Mật khẩu hiện tại không đúng.',
  PASSWORD_TOO_SHORT: `Mật khẩu cần ít nhất ${PASSWORD_MIN_LENGTH} ký tự.`,
  PASSWORD_TOO_LONG: `Mật khẩu dài tối đa ${PASSWORD_MAX_LENGTH} ký tự.`,
  INVALID_EMAIL: 'Địa chỉ email không hợp lệ.',
  INVALID_PHONE_NUMBER: 'Số điện thoại không hợp lệ.',
  CREDENTIAL_ACCOUNT_NOT_FOUND: 'Tài khoản này chưa có mật khẩu.',
  PROVIDER_NOT_FOUND: 'Cách đăng nhập này chưa được bật.',
  SOCIAL_ACCOUNT_ALREADY_LINKED: 'Tài khoản ngoài này đã được liên kết với một người dùng khác.',
  LINKED_ACCOUNT_ALREADY_EXISTS: 'Tài khoản ngoài này đã được liên kết.',
  FAILED_TO_UNLINK_LAST_ACCOUNT: 'Không thể gỡ cách đăng nhập duy nhất của tài khoản.',
  SESSION_EXPIRED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
};

/** What to say when the library reports something the UI has no specific wording for. */
const BY_STATUS: Record<number, { code: CommonErrorCode; message: string }> = {
  400: { code: 'VALIDATION_ERROR', message: 'Dữ liệu gửi lên không hợp lệ.' },
  401: { code: 'UNAUTHENTICATED', message: 'Bạn cần đăng nhập để tiếp tục.' },
  403: { code: 'FORBIDDEN', message: 'Yêu cầu bị từ chối.' },
  404: { code: 'NOT_FOUND', message: 'Không tìm thấy đường dẫn này.' },
  429: { code: 'RATE_LIMITED', message: 'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.' },
};
const UNEXPECTED = {
  code: 'INTERNAL_ERROR',
  message: 'Đã có lỗi xảy ra ở máy chủ. Vui lòng thử lại.',
} as const;

/** The `code` of a Better Auth error body, if it has one. */
export function authErrorCode(body: unknown): string | undefined {
  const code = (body as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** True when the library rejected a one-time code as wrong (not merely expired). */
export function isWrongCode(body: unknown): boolean {
  const code = authErrorCode(body);
  return code === 'INVALID_OTP' || code === 'TOO_MANY_ATTEMPTS';
}

/** Turns a failed Better Auth answer into the error the API contract promises. */
export function translateAuthError(status: number, body: unknown): AppError {
  const code = authErrorCode(body);
  const message = code === undefined ? undefined : MESSAGES[code];
  if (code !== undefined && message !== undefined) {
    return new AppError(status, code, message);
  }
  const fallback = BY_STATUS[status] ?? UNEXPECTED;
  return new AppError(BY_STATUS[status] ? status : 500, fallback.code, fallback.message);
}
