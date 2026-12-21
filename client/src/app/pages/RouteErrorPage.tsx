import { useEffect } from 'react';
import { useRouteError } from 'react-router';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Button } from '@/components/ui/button';

/** Shown instead of a blank screen when a page crashes while rendering. */
export function RouteErrorPage() {
  const error = useRouteError();
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <ThemeToggle className="absolute top-3 right-4" />
      <h1 className="text-xl font-semibold">Đã có lỗi xảy ra</h1>
      <p className="text-subtle">Trang không hiển thị được. Hãy tải lại trang để thử lần nữa.</p>
      <Button onClick={() => window.location.reload()}>Tải lại trang</Button>
    </main>
  );
}
