import { normalizePhoneNumber, passwordSchema, PASSWORD_MIN_LENGTH } from '@app/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { usePageTitle } from '@/lib/use-page-title';
import { authApi, isEmail } from './auth-api';

/**
 * C1: reset a forgotten password with a code sent to the e-mail address or phone number of
 * the account. The first step answers the same whether the account exists or not.
 */
export function ForgotPasswordPage() {
  usePageTitle('Quên mật khẩu');
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [identifierError, setIdentifierError] = useState<string>();
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string>();

  const id = identifier.trim();
  const byEmail = isEmail(id);

  const requestCode = useMutation({
    mutationFn: () => (byEmail ? authApi.requestEmailReset(id) : authApi.requestPhoneReset(id)),
    onSuccess: () => setCodeSent(true),
  });
  const reset = useMutation({
    mutationFn: () =>
      byEmail
        ? authApi.resetPasswordByEmail(id, code.trim(), password)
        : authApi.resetPasswordByPhone(id, code.trim(), password),
    onSuccess: () =>
      navigate('/dang-nhap', {
        replace: true,
        state: { notice: 'Mật khẩu đã được đổi. Hãy đăng nhập bằng mật khẩu mới.' },
      }),
  });

  function onRequest(event: FormEvent) {
    event.preventDefault();
    const problem = !id
      ? 'Vui lòng nhập email hoặc số điện thoại.'
      : !byEmail && !normalizePhoneNumber(id)
        ? 'Số điện thoại không hợp lệ.'
        : undefined;
    setIdentifierError(problem);
    if (!problem) requestCode.mutate();
  }

  function onReset(event: FormEvent) {
    event.preventDefault();
    const parsed = passwordSchema.safeParse(password);
    setPasswordError(parsed.success ? undefined : parsed.error.issues[0]?.message);
    if (parsed.success && code.trim()) reset.mutate();
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Quên mật khẩu</h1>

      {!codeSent ? (
        <form onSubmit={onRequest} noValidate className="flex flex-col gap-4">
          <p className="text-subtle">
            Nhập email hoặc số điện thoại của tài khoản. Chúng tôi sẽ gửi một mã để bạn đặt mật khẩu
            mới.
          </p>
          <TextField
            label="Email hoặc số điện thoại"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            error={identifierError}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
          />
          {requestCode.isError && <Alert tone="danger">{requestCode.error.message}</Alert>}
          <Button type="submit" disabled={requestCode.isPending}>
            Gửi mã
          </Button>
        </form>
      ) : (
        <form onSubmit={onReset} noValidate className="flex flex-col gap-4">
          <Alert tone="info">
            Nếu <strong className="break-all">{id}</strong> có tài khoản, một mã gồm 6 chữ số đã
            được gửi tới đó.
          </Alert>
          <TextField
            label="Mã xác minh"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            autoFocus
          />
          <TextField
            label="Mật khẩu mới"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={passwordError}
            autoComplete="new-password"
            hint={`Ít nhất ${PASSWORD_MIN_LENGTH} ký tự.`}
          />
          {reset.isError && <Alert tone="danger">{reset.error.message}</Alert>}
          <Button type="submit" disabled={reset.isPending || !code.trim()}>
            Đặt lại mật khẩu
          </Button>
          <Button
            type="button"
            variant="link"
            className="self-start px-0"
            onClick={() => {
              setCodeSent(false);
              reset.reset();
            }}
          >
            Dùng email hoặc số điện thoại khác
          </Button>
        </form>
      )}

      <p className="text-subtle">
        <Link to="/dang-nhap" className="rounded-sm text-primary hover:underline">
          Quay lại đăng nhập
        </Link>
      </p>
    </section>
  );
}
