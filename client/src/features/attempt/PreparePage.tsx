import { START_BLOCK_MESSAGES, type PrepareView, type StartResult } from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { apiFetch, type ApiError } from '@/lib/api';
import { formatSchoolTime } from '@/lib/school-time';
import { usePageTitle } from '@/lib/use-page-title';

const CAMERA_TEXT = {
  tat: 'Không dùng camera',
  tuy_chon: 'Camera tùy chọn',
  bat_buoc_may_tinh: 'Bắt buộc bật camera khi làm trên máy tính',
} as const;

/** `1:05:09` or `05:09`. */
function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mmss = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return hours > 0 ? `${hours}:${mmss}` : mmss;
}

/**
 * Milliseconds left until `target` by the server's clock: the gap between server and device is
 * taken once when the page loads, so changing the device's clock changes nothing.
 */
function useServerCountdown(target: string | undefined, serverTime: string | undefined) {
  const [offset] = useState(() => (serverTime ? new Date(serverTime).getTime() - Date.now() : 0));
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    if (!target) return;
    const timer = window.setInterval(() => setNow(Date.now() + offset), 1000);
    return () => window.clearInterval(timer);
  }, [target, offset]);
  return target ? new Date(target).getTime() - now : 0;
}

function Countdown({ view, onOpen }: { view: PrepareView; onOpen: () => void }) {
  const left = useServerCountdown(view.session.openAt, view.serverTime);
  const opened = left <= 0;
  const latest = useRef(onOpen);
  useEffect(() => {
    latest.current = onOpen;
  });
  // When the open time comes the page asks the server again, and keeps asking every 2 seconds
  // should the server still say "not yet" (a few milliseconds around the mark).
  useEffect(() => {
    if (!opened) return;
    latest.current();
    const timer = window.setInterval(() => latest.current(), 2000);
    return () => window.clearInterval(timer);
  }, [opened]);
  return (
    <p className="rounded-lg bg-primary-soft px-4 py-3 text-primary-strong">
      {/* The number changes every second: not read out each time. */}
      Mở sau{' '}
      <span aria-live="off" className="text-xl font-semibold tabular-nums">
        {formatCountdown(left)}
      </span>
      {opened && (
        <span role="status" className="sr-only">
          Đã tới giờ mở.
        </span>
      )}
    </p>
  );
}

/** H3: what the session is, and the Start button once it may be pressed (US-26). */
export function PreparePage() {
  const id = String(useParams().id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const prepare = useQuery<PrepareView, ApiError>({
    queryKey: ['prepare', id],
    queryFn: ({ signal }) => apiFetch<PrepareView>(`/sessions/${id}/prepare`, { signal }),
  });
  usePageTitle(prepare.data?.session.title ?? 'Chuẩn bị vào thi');
  const start = useMutation({
    mutationFn: () => apiFetch<StartResult>(`/sessions/${id}/start`, { method: 'POST', body: {} }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['schedule'] });
      await navigate(`/lam-bai/${result.attemptId}`);
    },
    onError: () => void prepare.refetch(),
  });

  if (!prepare.isSuccess) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Chuẩn bị vào thi</h1>
        {prepare.isError ? <LoadError what="ca thi" query={prepare} /> : <ListSkeleton />}
      </div>
    );
  }

  const view = prepare.data;
  const { session } = view;
  const facts = [
    ['Lớp', `${session.classroomName} · ${session.subjectName}`],
    ['Số câu', `${session.questionCount} câu`],
    ['Thời lượng', `${session.durationMinutes} phút`],
    ['Giờ mở', formatSchoolTime(session.openAt)],
    ['Giờ đóng vào thi', formatSchoolTime(session.closeAt)],
    ['Vào muộn', session.lateFullTime ? 'Vẫn đủ thời lượng' : 'Hạn nộp không quá giờ đóng vào thi'],
    ['Số lần làm', `${view.attemptsUsed}/${session.maxAttempts} đã dùng`],
    ['Thiết bị', session.devices === 'chi_may_tinh' ? 'Chỉ máy tính' : 'Máy tính hoặc điện thoại'],
    [
      'Giám sát',
      session.proctoring.enabled
        ? [
            CAMERA_TEXT[session.proctoring.camera],
            session.proctoring.fullscreen ? 'toàn màn hình trên máy tính' : null,
          ]
            .filter(Boolean)
            .join(', ')
        : 'Không giám sát',
    ],
  ] as const;

  return (
    <div className="flex flex-col gap-4">
      <Link to="/lich-thi" className="text-primary-strong hover:underline">
        ← Lịch thi
      </Link>
      <h1 className="text-xl font-semibold">{session.title}</h1>

      <dl className="grid gap-x-6 gap-y-2 rounded-xl border border-border bg-surface p-4 sm:grid-cols-[auto_1fr]">
        {facts.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-subtle">{term}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      {view.activeAttemptId ? (
        <>
          <Alert tone="info">Bạn đang làm dở bài này. Thời gian vẫn đang chạy.</Alert>
          <Button asChild className="self-start">
            <Link to={`/lam-bai/${view.activeAttemptId}`}>Làm tiếp</Link>
          </Button>
        </>
      ) : (
        <>
          {view.blocked === 'chua_mo' && (
            <Countdown view={view} onOpen={() => void prepare.refetch()} />
          )}
          {view.blocked && view.blocked !== 'chua_mo' && (
            <Alert tone="info">{START_BLOCK_MESSAGES[view.blocked]}</Alert>
          )}
          {start.isError && <Alert tone="danger">{start.error.message}</Alert>}
          <Button
            className="self-start"
            disabled={view.blocked !== null || start.isPending}
            onClick={() => start.mutate()}
          >
            Vào thi
          </Button>
          <p className="text-[13px] text-subtle">
            Khi vào thi, đồng hồ bắt đầu chạy theo giờ máy chủ và không dừng lại khi tải lại trang.
          </p>
        </>
      )}
    </div>
  );
}
