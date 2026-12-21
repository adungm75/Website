import { Link } from 'react-router';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Button } from '@/components/ui/button';
import { usePageTitle } from '@/lib/use-page-title';

export function NotFoundPage() {
  usePageTitle('Không tìm thấy trang');
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <ThemeToggle className="absolute top-3 right-4" />
      <h1 className="text-xl font-semibold">Không tìm thấy trang</h1>
      <p className="text-subtle">Đường dẫn này không tồn tại hoặc đã được đổi.</p>
      <Button asChild>
        <Link to="/">Về trang chủ</Link>
      </Button>
    </main>
  );
}
