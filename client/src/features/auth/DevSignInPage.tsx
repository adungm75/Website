import { DEMO_ACCOUNTS, DEMO_PASSWORD, type DemoAccount } from '@app/shared';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useSchoolConfig, useTerms } from '@/lib/school-config';
import { homePathFor, useRefreshMe } from '@/lib/session';
import { roleLabel } from '@/lib/terms';
import { usePageTitle } from '@/lib/use-page-title';
import { authApi } from './auth-api';

/**
 * Development only (section 13): one tap signs in as a seeded account. The route is not part
 * of a production build, and the accounts only exist after `npm run seed`.
 */
export function DevSignInPage() {
  usePageTitle('Đăng nhập nhanh');
  const { schoolType } = useSchoolConfig();
  const terms = useTerms();
  const navigate = useNavigate();
  const refreshMe = useRefreshMe();

  const signIn = useMutation({
    mutationFn: async (account: DemoAccount) => {
      await authApi.signInWithEmail(account.email, DEMO_PASSWORD);
      await refreshMe();
      return account;
    },
    onSuccess: (account) => navigate(homePathFor(account.role), { replace: true }),
  });

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Đăng nhập nhanh</h1>
      <p className="text-subtle">
        Chỉ có khi phát triển. Các tài khoản mẫu do lệnh <code>npm run seed</code> tạo, mật khẩu
        chung <code>{DEMO_PASSWORD}</code>.
      </p>
      {signIn.isError && <Alert tone="danger">{signIn.error.message}</Alert>}
      <ul className="flex flex-col gap-2">
        {DEMO_ACCOUNTS[schoolType].map((account) => (
          <li key={account.email}>
            <Button
              variant="outline"
              className="h-auto min-h-11 w-full justify-between gap-3 py-2 text-left whitespace-normal"
              disabled={signIn.isPending}
              onClick={() => signIn.mutate(account)}
            >
              <span className="min-w-0">
                <span className="block font-medium">{account.name}</span>
                <span className="block text-xs break-all text-subtle">{account.email}</span>
              </span>
              <span className="shrink-0 text-xs text-subtle">{roleLabel(account.role, terms)}</span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
