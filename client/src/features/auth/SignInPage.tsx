import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { ApiError } from '@/lib/api';
import { usePublicConfig } from '@/lib/school-config';
import { isLocalPath, useRefreshMe } from '@/lib/session';
import { usePageTitle } from '@/lib/use-page-title';
import { authApi, isEmail } from './auth-api';
import { externalErrorMessage } from './external';
import { ExternalSignIn } from './ExternalSignIn';
import { VerifyEmailStep } from './VerifyEmailStep';

/** C1: sign in with Google or Microsoft, or with e-mail or phone number and a password. */
export function SignInPage() {
  usePageTitle('Đăng nhập');
  const [params] = useSearchParams();
  const location = useLocation();
  const { data: config } = usePublicConfig();
  const refreshMe = useRefreshMe();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});
  /** Set when the server says the address still has to be confirmed with the mailed code. */
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);

  const next = params.get('next');
  const externalError = params.get('error');
  /** For example "password changed" after a reset. */
  const notice = (location.state as { notice?: string } | null)?.notice;

  const signIn = useMutation({
    mutationFn: async () => {
      const id = identifier.trim();
      await (isEmail(id)
        ? authApi.signInWithEmail(id, password)
        : authApi.signInWithPhone(id, password));
      await refreshMe(); // the guest-only guard now moves on to the right page
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(identifier.trim());
      }
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const problems = {
      identifier: identifier.trim() ? undefined : 'Vui lòng nhập email hoặc số điện thoại.',
      password: password ? undefined : 'Vui lòng nhập mật khẩu.',
    };
    setErrors(problems);
    if (!problems.identifier && !problems.password) signIn.mutate();
  }

  if (unverifiedEmail) {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Đăng nhập</h1>
        <Alert tone="info">Email của bạn chưa được xác minh.</Alert>
        <VerifyEmailStep email={unverifiedEmail} onBack={() => setUnverifiedEmail(null)} />
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Đăng nhập</h1>

      {externalError && <Alert tone="danger">{externalErrorMessage(externalError)}</Alert>}
      {notice && !signIn.isError && <Alert tone="success">{notice}</Alert>}

      <ExternalSignIn callbackURL={isLocalPath(next) ? next : '/'} />

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField
          label="Email hoặc số điện thoại"
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          error={errors.identifier}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
        <TextField
          label="Mật khẩu"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
          autoComplete="current-password"
        />
        {signIn.isError && <Alert tone="danger">{signIn.error.message}</Alert>}
        <Button type="submit" disabled={signIn.isPending}>
          Đăng nhập
        </Button>
      </form>

      <div className="flex flex-wrap justify-between gap-2">
        <Link to="/quen-mat-khau" className="rounded-sm text-primary hover:underline">
          Quên mật khẩu?
        </Link>
        <p className="text-subtle">
          Chưa có tài khoản?{' '}
          <Link to="/dang-ky" className="rounded-sm text-primary hover:underline">
            Đăng ký
          </Link>
        </p>
      </div>

      {config?.devLogin && (
        <Link
          to="/dev/dang-nhap-nhanh"
          className="rounded-sm text-xs text-muted-foreground underline"
        >
          Đăng nhập nhanh bằng tài khoản mẫu (chỉ có khi phát triển)
        </Link>
      )}
    </section>
  );
}
