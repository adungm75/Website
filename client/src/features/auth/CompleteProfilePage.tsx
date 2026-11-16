import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { useTerms } from '@/lib/school-config';
import { homePathFor, useCurrentUser, useRefreshMe } from '@/lib/session';
import { usePageTitle } from '@/lib/use-page-title';
import { authApi } from './auth-api';
import { SignOutButton } from './SignOutButton';

/**
 * First sign-in at a high school (section 8.1): the birth date is required before anything
 * else, because learners under 16 need a parent's consent for camera proctoring.
 */
export function CompleteProfilePage() {
  usePageTitle('Hoàn tất hồ sơ');
  const me = useCurrentUser();
  const terms = useTerms();
  const refreshMe = useRefreshMe();
  const [birthDate, setBirthDate] = useState('');
  const [code, setCode] = useState(me.code ?? '');
  const [birthDateError, setBirthDateError] = useState<string>();

  const save = useMutation({
    mutationFn: async () => {
      await authApi.updateProfile({ birthDate, ...(code.trim() && { code }) });
      await refreshMe();
    },
  });

  if (!me.needsBirthDate) return <Navigate to={homePathFor(me.role)} replace />;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBirthDateError(birthDate ? undefined : 'Vui lòng nhập ngày sinh.');
    if (birthDate) save.mutate();
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Hoàn tất hồ sơ</h1>
      <p className="text-subtle">
        Xin chào {me.name}. Trước khi dùng hệ thống, hãy cho biết ngày sinh của bạn. Nhà trường cần
        ngày sinh để biết khi nào phải xin ý kiến phụ huynh về việc giám sát bằng camera.
      </p>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField
          label="Ngày sinh"
          type="date"
          value={birthDate}
          onChange={(event) => setBirthDate(event.target.value)}
          error={birthDateError}
          autoComplete="bday"
        />
        <TextField
          label={`${terms.learnerCode} (không bắt buộc)`}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        {save.isError && <Alert tone="danger">{save.error.message}</Alert>}
        <Button type="submit" disabled={save.isPending}>
          Tiếp tục
        </Button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <p className="text-xs text-muted-foreground">Không phải tài khoản của bạn?</p>
        <SignOutButton />
      </div>
    </section>
  );
}
