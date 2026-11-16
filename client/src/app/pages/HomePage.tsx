import type { HealthResponse } from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react';
import { Link, Navigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { ApiError, apiFetch } from '@/lib/api';
import { useSchoolConfig } from '@/lib/school-config';
import { homePathFor, useMe } from '@/lib/session';
import { usePageTitle } from '@/lib/use-page-title';

function ServerStatus() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => apiFetch<HealthResponse>('/health', { signal }),
  });

  if (health.isPending) {
    return (
      <p role="status" className="flex items-center gap-2 text-muted-foreground">
        <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
        Đang kiểm tra kết nối máy chủ…
      </p>
    );
  }

  if (health.isError) {
    const offline = health.error instanceof ApiError && health.error.isNetworkError;
    return (
      <div role="alert" className="flex flex-col items-center gap-3">
        <p className="flex items-center gap-2 text-warning-foreground">
          <CircleAlert aria-hidden="true" className="size-4" />
          {offline ? 'Không kết nối được tới máy chủ' : 'Máy chủ đang gặp sự cố'}
        </p>
        <Button variant="outline" onClick={() => void health.refetch()}>
          Thử lại
        </Button>
      </div>
    );
  }

  return (
    <p role="status" className="flex items-center gap-2 text-success">
      <CircleCheck aria-hidden="true" className="size-4" />
      Máy chủ hoạt động bình thường
    </p>
  );
}

/** Landing page for signed-out visitors; a signed-in user goes straight to their start page. */
export function HomePage() {
  const { systemName } = useSchoolConfig();
  const me = useMe();
  usePageTitle();

  if (me.data) return <Navigate to={homePathFor(me.data.role)} replace />;

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-12 text-center">
      <div>
        <h1 className="text-3xl font-bold text-primary">{systemName}</h1>
        <p className="mt-2 text-base text-subtle">
          Thi trắc nghiệm trực tuyến có giám sát, chấm điểm tự động.
        </p>
      </div>
      <Button asChild size="lg">
        <Link to="/dang-nhap">Đăng nhập</Link>
      </Button>
      <ServerStatus />
    </main>
  );
}
