import { passwordSchema, PASSWORD_MIN_LENGTH, updateProfileSchema, type Me } from '@app/shared';
import { useMutation } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { browser } from '@/lib/browser';
import { fieldErrors } from '@/lib/form-errors';
import { usePublicConfig, useTerms } from '@/lib/school-config';
import { useCurrentUser, useRefreshMe } from '@/lib/session';
import { roleLabel } from '@/lib/terms';
import { usePageTitle } from '@/lib/use-page-title';
import { ConsentPanel } from '../consent/ConsentPanel';
import { authApi } from './auth-api';
import { PROVIDER_NAMES, type ExternalProvider } from './external';
import { SignOutButton } from './SignOutButton';

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-xl border border-border bg-surface p-4 md:p-6">
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      <div className="mt-4 flex flex-col gap-4">{children}</div>
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-all">{value}</dd>
    </div>
  );
}

type ProfileField = 'name' | 'birthDate' | 'code';

function ProfileSection({ me }: { me: Me }) {
  const terms = useTerms();
  const refreshMe = useRefreshMe();
  const [name, setName] = useState(me.name);
  const [birthDate, setBirthDate] = useState(me.birthDate ?? '');
  const [code, setCode] = useState(me.code ?? '');
  const [errors, setErrors] = useState<Partial<Record<ProfileField, string>>>({});

  const save = useMutation({
    mutationFn: async () => {
      // An untouched empty birth date is not sent: a date can be set but never cleared.
      await authApi.updateProfile({ name, code, ...(birthDate && { birthDate }) });
      await refreshMe();
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const result = updateProfileSchema.safeParse({ name, code, ...(birthDate && { birthDate }) });
    setErrors(result.success ? {} : fieldErrors<ProfileField>(result.error));
    if (result.success) save.mutate();
  }

  return (
    <Section title="Hồ sơ">
      <dl className="grid gap-3 sm:grid-cols-2">
        <Fact label="Vai trò" value={roleLabel(me.role, terms)} />
        {me.email && <Fact label="Email" value={me.email} />}
        {me.phoneNumber && <Fact label="Số điện thoại" value={me.phoneNumber} />}
        {me.homeClass && <Fact label={terms.homeClass} value={me.homeClass} />}
      </dl>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField
          label="Họ và tên"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
          autoComplete="name"
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Ngày sinh"
            type="date"
            value={birthDate}
            onChange={(event) => setBirthDate(event.target.value)}
            error={errors.birthDate}
            autoComplete="bday"
          />
          <TextField
            label={me.role === 'nguoi_hoc' ? terms.learnerCode : 'Mã số'}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            error={errors.code}
          />
        </div>
        {save.isError && <Alert tone="danger">{save.error.message}</Alert>}
        {save.isSuccess && <Alert tone="success">Đã lưu hồ sơ.</Alert>}
        <Button type="submit" className="self-start" disabled={save.isPending}>
          Lưu hồ sơ
        </Button>
      </form>
    </Section>
  );
}

function ExternalAccounts({ me }: { me: Me }) {
  const { data: config } = usePublicConfig();
  const link = useMutation({
    mutationFn: (provider: ExternalProvider) =>
      authApi.startExternal(provider, '/tai-khoan', 'link'),
    onSuccess: ({ url }) => browser.redirect(url),
  });

  const providers = (config?.signInMethods ?? []).filter(
    (method): method is ExternalProvider => method === 'google' || method === 'microsoft',
  );
  if (providers.length === 0) return null;

  return (
    <>
      <ul className="flex flex-col gap-2">
        {providers.map((provider) => {
          const linked = me.linkedProviders.includes(provider);
          return (
            <li
              key={provider}
              className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
            >
              <span>
                <span className="font-medium">{PROVIDER_NAMES[provider]}</span>
                <span className="text-subtle"> · {linked ? 'Đã liên kết' : 'Chưa liên kết'}</span>
              </span>
              {!linked && (
                <Button
                  variant="outline"
                  disabled={link.isPending}
                  onClick={() => link.mutate(provider)}
                >
                  Liên kết {PROVIDER_NAMES[provider]}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {link.isError && <Alert tone="danger">{link.error.message}</Alert>}
    </>
  );
}

function ChangePassword() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [errors, setErrors] = useState<{ current?: string; next?: string }>({});

  const change = useMutation({
    mutationFn: () => authApi.changePassword(currentPassword, newPassword),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = passwordSchema.safeParse(newPassword);
    const problems = {
      current: currentPassword ? undefined : 'Vui lòng nhập mật khẩu hiện tại.',
      next: parsed.success ? undefined : parsed.error.issues[0]?.message,
    };
    setErrors(problems);
    if (!problems.current && !problems.next) change.mutate();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <h3 className="font-medium">Đổi mật khẩu</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Mật khẩu hiện tại"
          type="password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          error={errors.current}
          autoComplete="current-password"
        />
        <TextField
          label="Mật khẩu mới"
          type="password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          error={errors.next}
          autoComplete="new-password"
          hint={`Ít nhất ${PASSWORD_MIN_LENGTH} ký tự.`}
        />
      </div>
      {change.isError && <Alert tone="danger">{change.error.message}</Alert>}
      {change.isSuccess && (
        <Alert tone="success">Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.</Alert>
      )}
      <Button type="submit" variant="outline" className="self-start" disabled={change.isPending}>
        Đổi mật khẩu
      </Button>
    </form>
  );
}

/** C2: profile, ways to sign in, password, sign-out. */
export function AccountPage() {
  usePageTitle('Tài khoản');
  const me = useCurrentUser();

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-xl font-semibold">Tài khoản</h1>
      <ProfileSection me={me} />
      <Section title="Đăng nhập">
        <ExternalAccounts me={me} />
        {me.hasPassword ? (
          <ChangePassword />
        ) : (
          <p className="text-subtle">
            Tài khoản này đăng nhập bằng tài khoản ngoài nên không có mật khẩu riêng.
          </p>
        )}
      </Section>
      {me.role === 'nguoi_hoc' && (
        <Section title="Đồng ý giám sát">
          <ConsentPanel />
        </Section>
      )}
      <div className="flex justify-end">
        <SignOutButton />
      </div>
    </div>
  );
}
