import {
  emailSignUpSchema,
  passwordSchema,
  personNameSchema,
  phoneNumberSchema,
  PASSWORD_MIN_LENGTH,
} from '@app/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { fieldErrors } from '@/lib/form-errors';
import { useRefreshMe } from '@/lib/session';
import { usePageTitle } from '@/lib/use-page-title';
import { authApi } from './auth-api';
import { ExternalSignIn } from './ExternalSignIn';
import { VerifyEmailStep } from './VerifyEmailStep';

type Method = 'email' | 'phone';
type Field = 'name' | 'email' | 'phoneNumber' | 'password';

const phoneFormSchema = z.object({
  name: personNameSchema,
  phoneNumber: phoneNumberSchema,
  password: passwordSchema,
});

const METHODS: { id: Method; label: string }[] = [
  { id: 'email', label: 'Email' },
  { id: 'phone', label: 'Số điện thoại' },
];

/** Last step of signing up with a phone number: the code that was texted to it. */
function PhoneCodeStep({
  account,
  onBack,
}: {
  account: { name: string; phoneNumber: string; password: string };
  onBack: () => void;
}) {
  const [code, setCode] = useState('');
  const refreshMe = useRefreshMe();
  const finish = useMutation({
    mutationFn: async () => {
      await authApi.signUpWithPhone({ ...account, code: code.trim() });
      await refreshMe(); // the guest-only guard now moves on to the start page
    },
  });
  const resend = useMutation({ mutationFn: () => authApi.sendPhoneCode(account.phoneNumber) });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (code.trim()) finish.mutate();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <p className="text-subtle">
        Chúng tôi đã gửi một mã OTP gồm 6 chữ số tới số <strong>{account.phoneNumber}</strong>. Mã
        có hiệu lực trong 5 phút.
      </p>
      <TextField
        label="Mã OTP"
        value={code}
        onChange={(event) => setCode(event.target.value)}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        autoFocus
      />
      {finish.isError && <Alert tone="danger">{finish.error.message}</Alert>}
      {resend.isSuccess && !finish.isError && <Alert tone="success">Đã gửi mã mới.</Alert>}
      {resend.isError && <Alert tone="danger">{resend.error.message}</Alert>}
      <Button type="submit" disabled={finish.isPending || !code.trim()}>
        Hoàn tất đăng ký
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

/** C1: open an account with e-mail or phone number; both are confirmed with a 6-digit code. */
export function SignUpPage() {
  usePageTitle('Đăng ký');
  const [method, setMethod] = useState<Method>('email');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [awaitingCode, setAwaitingCode] = useState(false);

  // Step 1 asks the server for a code; the account itself is confirmed in step 2.
  const requestCode = useMutation({
    mutationFn: () =>
      method === 'email'
        ? authApi.signUpWithEmail({ name, email, password })
        : authApi.sendPhoneCode(phoneNumber),
    onSuccess: () => setAwaitingCode(true),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const result =
      method === 'email'
        ? emailSignUpSchema.safeParse({ name, email, password })
        : phoneFormSchema.safeParse({ name, phoneNumber, password });
    setErrors(result.success ? {} : fieldErrors<Field>(result.error));
    if (result.success) requestCode.mutate();
  }

  function chooseMethod(next: Method) {
    setMethod(next);
    setErrors({});
    requestCode.reset();
  }

  if (awaitingCode) {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Đăng ký</h1>
        {method === 'email' ? (
          <VerifyEmailStep email={email.trim()} onBack={() => setAwaitingCode(false)} />
        ) : (
          <PhoneCodeStep
            account={{ name, phoneNumber, password }}
            onBack={() => setAwaitingCode(false)}
          />
        )}
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Đăng ký</h1>

      <ExternalSignIn callbackURL="/" />

      <div role="group" aria-label="Cách đăng ký" className="grid grid-cols-2 gap-2">
        {METHODS.map(({ id, label }) => (
          <Button
            key={id}
            type="button"
            variant={method === id ? 'secondary' : 'ghost'}
            aria-pressed={method === id}
            onClick={() => chooseMethod(id)}
          >
            {label}
          </Button>
        ))}
      </div>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField
          label="Họ và tên"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
          autoComplete="name"
        />
        {method === 'email' ? (
          <TextField
            label="Email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={errors.email}
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
          />
        ) : (
          <TextField
            label="Số điện thoại"
            type="tel"
            value={phoneNumber}
            onChange={(event) => setPhoneNumber(event.target.value)}
            error={errors.phoneNumber}
            autoComplete="tel"
            hint="Ví dụ: 0901 234 567"
          />
        )}
        <TextField
          label="Mật khẩu"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
          autoComplete="new-password"
          hint={`Ít nhất ${PASSWORD_MIN_LENGTH} ký tự.`}
        />
        {requestCode.isError && <Alert tone="danger">{requestCode.error.message}</Alert>}
        <Button type="submit" disabled={requestCode.isPending}>
          {method === 'email' ? 'Đăng ký' : 'Gửi mã OTP'}
        </Button>
      </form>

      <p className="text-subtle">
        Đã có tài khoản?{' '}
        <Link to="/dang-nhap" className="rounded-sm text-primary hover:underline">
          Đăng nhập
        </Link>
      </p>
    </section>
  );
}
