import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { useRefreshMe } from '@/lib/session';
import { authApi } from './auth-api';

/**
 * Second step of signing up with e-mail (and of signing in to an account that never finished
 * it): type the 6-digit code from the mailbox. A right code opens the session.
 */
export function VerifyEmailStep({ email, onBack }: { email: string; onBack: () => void }) {
  const [code, setCode] = useState('');
  const refreshMe = useRefreshMe();

  const verify = useMutation({
    mutationFn: async () => {
      await authApi.verifyEmail(email, code.trim());
      await refreshMe(); // the guest-only guard now moves on to the right page
    },
  });
  const resend = useMutation({ mutationFn: () => authApi.resendEmailCode(email) });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (code.trim()) verify.mutate();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <p className="text-subtle">
        Chúng tôi đã gửi một mã gồm 6 chữ số tới <strong className="break-all">{email}</strong>. Mã
        có hiệu lực trong 10 phút.
      </p>
      <TextField
        label="Mã xác minh"
        value={code}
        onChange={(event) => setCode(event.target.value)}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        autoFocus
      />
      {verify.isError && <Alert tone="danger">{verify.error.message}</Alert>}
      {resend.isSuccess && !verify.isError && (
        <Alert tone="success">Đã gửi mã mới. Hãy kiểm tra hộp thư.</Alert>
      )}
      {resend.isError && <Alert tone="danger">{resend.error.message}</Alert>}
      <Button type="submit" disabled={verify.isPending || !code.trim()}>
        Xác minh
      </Button>
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="link" className="px-0" onClick={onBack}>
          Quay lại
        </Button>
        <Button
          type="button"
          variant="link"
          className="px-0"
          disabled={resend.isPending}
          onClick={() => resend.mutate()}
        >
          Gửi lại mã
        </Button>
      </div>
    </form>
  );
}
