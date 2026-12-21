import { BookOpenCheck, ChartNoAxesCombined, ShieldCheck, Sparkles } from 'lucide-react';
import { Outlet, useLocation } from 'react-router';
import { ThemeToggle } from '@/components/ThemeToggle';
import { SystemName } from './SystemName';

const features = [
  [
    Sparkles,
    'Soạn đề với AI',
    'Tạo câu hỏi từ chủ đề hoặc tài liệu, rồi duyệt từng câu trước khi dùng.',
  ],
  [
    ShieldCheck,
    'Giám sát trong lúc thi',
    'Theo dõi phiên làm bài và gửi cảnh báo ngay khi phát hiện bất thường.',
  ],
  [
    ChartNoAxesCombined,
    'Chấm điểm tự động',
    'Xem điểm, phân tích kết quả và theo dõi tiến bộ qua từng kỳ thi.',
  ],
] as const;

export function PublicLayout() {
  const { pathname } = useLocation();
  const landing = pathname === '/' || pathname === '/dang-nhap';
  return (
    <div className="min-h-dvh bg-[image:var(--public-background)]">
      <header className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-4 lg:px-10">
        <SystemName className="mr-auto text-lg sm:text-xl" />
        {landing && (
          <a href="#tinh-nang" className="text-sm font-medium text-primary-strong hover:underline">
            Tính năng ↓
          </a>
        )}
        <ThemeToggle />
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-12 lg:px-10">
        <div
          className={
            landing
              ? 'grid items-center gap-6 py-4 lg:min-h-[68vh] lg:grid-cols-[1fr_440px] lg:gap-16 lg:py-14'
              : 'mx-auto max-w-md py-8'
          }
        >
          {landing && (
            <div className="text-center lg:text-left">
              <p className="mb-6 hidden items-center gap-2 text-sm font-semibold text-primary-strong lg:flex">
                <BookOpenCheck size={20} /> Nền tảng thi trực tuyến
              </p>
              <p className="text-3xl font-bold leading-tight tracking-tight sm:text-5xl lg:text-[clamp(3rem,4.4vw,4rem)]">
                Thi thông minh.
                <br />
                <span className="text-primary">Giám sát bằng AI.</span>
              </p>
              <p className="mt-5 hidden max-w-md text-lg leading-relaxed text-subtle lg:block">
                Từ soạn đề đến xem kết quả, Quizz AI giúp giảng viên tổ chức kỳ thi và người học làm
                bài ngay trên trình duyệt.
              </p>
              <div
                aria-hidden="true"
                className="mt-8 hidden max-w-sm -rotate-2 rounded-2xl border border-surface dark:border-border bg-surface/80 p-5 shadow-lg shadow-blue-900/10 lg:block motion-safe:transition-transform hover:rotate-0"
              >
                <div className="flex justify-between text-sm font-semibold text-primary">
                  Câu 08 / 10 <span>Toán học</span>
                </div>
                <div className="my-3 h-1 rounded bg-muted">
                  <div className="h-full w-4/5 rounded bg-primary" />
                </div>
                <p className="mb-3 font-medium">Đạo hàm của hàm số y = x² là gì?</p>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <span className="rounded-lg border border-primary bg-primary-soft p-3 text-primary-strong">
                    ◉ 2x
                  </span>
                  <span className="rounded-lg border p-3">○ x</span>
                </div>
              </div>
            </div>
          )}
          <div className="mx-auto w-full max-w-md rounded-3xl border border-surface bg-surface dark:border-border p-5 shadow-xl shadow-blue-900/10 sm:p-8">
            <Outlet />
          </div>
        </div>
        {landing && (
          <section id="tinh-nang" aria-label="Tính năng" className="mt-6 grid gap-4 md:grid-cols-3">
            {features.map(([Icon, name, detail]) => (
              <article
                key={name}
                className="rounded-2xl border border-surface dark:border-border bg-surface/70 p-5"
              >
                <Icon className="mb-3 text-primary" aria-hidden="true" />
                <h2 className="font-semibold">{name}</h2>
                <p className="mt-2 text-sm leading-relaxed text-subtle">{detail}</p>
              </article>
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
