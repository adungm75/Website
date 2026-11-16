export type ExternalProvider = 'google' | 'microsoft';

export const PROVIDER_NAMES: Record<ExternalProvider, string> = {
  google: 'Google',
  microsoft: 'Microsoft của trường',
};

/** Why Google or Microsoft sent the browser back without a session (`?error=` on the page). */
export function externalErrorMessage(code: string): string {
  switch (code) {
    case 'tenant_not_allowed':
      return 'Tài khoản Microsoft này không thuộc trường. Hãy dùng tài khoản do trường cấp.';
    case 'account_not_linked':
      return 'Email này đã có tài khoản nhưng chưa được xác minh. Hãy đăng nhập bằng mật khẩu và nhập mã xác minh trước.';
    case 'access_denied':
      return 'Việc đăng nhập đã bị hủy.';
    default:
      return 'Đăng nhập không thành công. Vui lòng thử lại.';
  }
}
