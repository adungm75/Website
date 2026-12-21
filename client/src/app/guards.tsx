import type { Role } from '@app/shared';
import { LoaderCircle } from 'lucide-react';
import { Link, Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { destinationAfterSignIn, homePathFor, useCurrentUser, useMe } from '@/lib/session';
import { usePageTitle } from '@/lib/use-page-title';
import { LearnerLayout } from './layouts/LearnerLayout';
import { StaffLayout } from './layouts/StaffLayout';

export const SIGN_IN_PATH = '/dang-nhap';
export const COMPLETE_PROFILE_PATH = '/hoan-tat-ho-so';

function CenteredMessage({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      {children}
    </main>
  );
}

function SessionLoading() {
  return (
    <CenteredMessage>
      <p role="status" className="flex items-center gap-2 text-muted-foreground">
        <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
        Đang tải…
      </p>
    </CenteredMessage>
  );
}

function SessionError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const offline = error instanceof ApiError && error.isNetworkError;
  return (
    <CenteredMessage>
      <ThemeToggle className="absolute top-3 right-4" />
      <p role="alert" className="text-base font-medium">
        {offline ? 'Không kết nối được tới máy chủ' : 'Không tải được phiên đăng nhập'}
      </p>
      <p className="text-subtle">Hãy kiểm tra kết nối mạng rồi thử lại.</p>
      <Button onClick={onRetry}>Thử lại</Button>
    </CenteredMessage>
  );
}

function ForbiddenPage({ home }: { home: string }) {
  usePageTitle('Không có quyền');
  return (
    <CenteredMessage>
      <ThemeToggle className="absolute top-3 right-4" />
      <h1 className="text-xl font-semibold">Bạn không có quyền xem trang này</h1>
      <p className="text-subtle">Trang này dành cho vai trò khác với tài khoản của bạn.</p>
      <Button asChild>
        <Link to={home}>Về trang của tôi</Link>
      </Button>
    </CenteredMessage>
  );
}

/**
 * Screens behind a sign-in. A visitor goes to the sign-in page (which brings them back
 * afterwards); a role that is not allowed gets a clear page instead of a silent redirect.
 * This only shapes the UI: every API checks the session and the role again.
 */
export function RequireAuth({ roles }: { roles?: readonly Role[] }) {
  const me = useMe();
  const location = useLocation();

  if (me.isPending) return <SessionLoading />;
  if (me.isError) return <SessionError error={me.error} onRetry={() => void me.refetch()} />;
  if (!me.data) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`${SIGN_IN_PATH}?next=${next}`} replace />;
  }
  if (me.data.needsBirthDate && location.pathname !== COMPLETE_PROFILE_PATH) {
    return <Navigate to={COMPLETE_PROFILE_PATH} replace />;
  }
  if (roles && !roles.includes(me.data.role)) {
    return <ForbiddenPage home={homePathFor(me.data.role)} />;
  }
  return <Outlet />;
}

/**
 * Sign-in, sign-up and password reset. As soon as a session exists (also right after a
 * successful sign-in on one of these pages) the user moves on: to the page they first asked
 * for, or to the start page of their role.
 */
export function GuestOnly() {
  const me = useMe();
  const [params] = useSearchParams();
  if (me.data) {
    return <Navigate to={destinationAfterSignIn(params.get('next'), me.data.role)} replace />;
  }
  return <Outlet />;
}

/** Shell of a screen every role can open: learners get their tabs, staff their sidebar. */
export function RoleShell() {
  return useCurrentUser().role === 'nguoi_hoc' ? <LearnerLayout /> : <StaffLayout />;
}
