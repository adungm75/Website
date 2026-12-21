import type { ViolationNotice, ViolationType } from '@app/shared';
import { AlertDialog } from 'radix-ui';
import { Octagon, ShieldAlert, TriangleAlert } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { ThemeToggle } from '@/components/ThemeToggle';
import { EvidencePhoto } from '@/components/EvidencePhoto';
import { Button } from '@/components/ui/button';
import { formatSchoolClock } from '@/lib/school-time';
import { lower } from '@/lib/terms';
import { useTerms } from '@/lib/school-config';
import { cn } from '@/lib/utils';

/**
 * What the learner is told happened, in their own terms (section 10.7). The teacher's labels are
 * `VIOLATION_LABELS` in shared; a new type needs a line in both.
 */
const WHAT_HAPPENED: Record<ViolationType, string> = {
  '01': 'Camera không thấy mặt bạn',
  '02': 'Camera thấy nhiều hơn một người',
  '03': 'Bạn vừa quay mặt đi chỗ khác',
  '04': 'Bạn vừa chuyển sang tab khác',
  '05': 'Bạn vừa rời trang thi',
  '07': 'Bạn vừa chuyển sang cửa sổ khác',
  '08': 'Chuột vừa rời vùng thi',
  '09': 'Bạn vừa bấm phím chụp màn hình',
  '11': 'Camera phát hiện điện thoại. Vui lòng đưa điện thoại ra khỏi khu vực thi',
  '10': 'Bạn vừa thoát chế độ toàn màn hình',
};

const LEVEL_LABELS: Record<number, string> = {
  1: 'Nhắc nhở',
  2: 'Cảnh báo',
  3: 'Báo đỏ',
  4: 'Dừng bài',
};

const timeOf = formatSchoolClock;

/** The "Cảnh báo x/3" chip of the top bar, coloured by the current count (section 10.7). */
export function WarningChip({ count }: { count: number }) {
  return (
    <span
      data-testid="warning-chip"
      data-level={count}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-medium',
        count === 0 && 'border-border bg-muted text-subtle',
        count === 1 && 'border-chip-border bg-chip text-chip-foreground',
        count === 2 && 'border-warning bg-warning-soft text-warning-foreground',
        count >= 3 && 'border-danger bg-danger-soft text-danger-foreground',
      )}
    >
      <ShieldAlert aria-hidden="true" className="size-4" />
      Cảnh báo {Math.min(count, 3)}/3
    </span>
  );
}

/** Level 1: a small toast at the top that hides itself after 5 seconds. */
export function ViolationToast({
  notice,
  onDone,
}: {
  notice: ViolationNotice | null;
  onDone: () => void;
}) {
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => done.current(), 5_000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-16 z-30 mx-auto w-fit max-w-[calc(100vw-2rem)] rounded-lg border border-chip-border bg-surface px-4 py-2 text-sm shadow-md"
    >
      {WHAT_HAPPENED[notice.type]}. Đây là nhắc nhở {notice.count}/3.
    </div>
  );
}

/**
 * Levels 2 and 3: a dialog over the exam that stays until the learner says they understood.
 * Level 3 is a red box, never a red screen.
 */
export function ViolationDialog({
  notice,
  onClose,
  withPhoto = false,
}: {
  notice: ViolationNotice | null;
  onClose: () => void;
  /** The camera was on: a photo of the moment was taken (US-39). */
  withPhoto?: boolean;
}) {
  const terms = useTerms();
  const teacher = lower(terms.teacher);
  const open = notice !== null && (notice.level === 2 || notice.level === 3);
  const red = notice?.level === 3;
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay
          className={cn('fixed inset-0 z-40', red ? 'bg-overlay/55' : 'bg-overlay/50')}
        />
        {notice && (
          <AlertDialog.Content
            data-level={notice.level}
            // Only the button closes it: the learner must say they understood.
            onEscapeKeyDown={(event) => event.preventDefault()}
            className={cn(
              'fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl bg-surface p-5',
              red ? 'border-2 border-danger' : 'border border-border border-t-4 border-t-warning',
            )}
          >
            <div className="flex items-center gap-2">
              <TriangleAlert
                aria-hidden="true"
                className={cn('size-5', red ? 'text-danger' : 'text-warning')}
              />
              <span
                className={cn(
                  'text-[13px] font-medium',
                  red ? 'text-danger-foreground' : 'text-warning-foreground',
                )}
              >
                {red ? 'Báo đỏ · Cảnh báo 3/3' : `Cảnh báo ${notice.count}/3`}
              </span>
            </div>
            <AlertDialog.Title className="mt-2 text-base font-semibold">
              {red ? 'Lần vi phạm tiếp theo sẽ dừng bài' : WHAT_HAPPENED[notice.type]}
            </AlertDialog.Title>
            <AlertDialog.Description asChild>
              <div className="mt-2 flex flex-col gap-3">
                <p>
                  {red
                    ? `Hệ thống vừa ghi nhận: ${lower(WHAT_HAPPENED[notice.type])}. Đây là vi phạm thứ 3 của bạn. Nếu vi phạm thêm 1 lần, bài thi sẽ dừng và tự nộp phần đã làm.`
                    : 'Đây là vi phạm thứ 2 của bạn. Lần thứ 3 hệ thống sẽ báo đỏ, đến lần thứ 4 bài thi sẽ dừng và tự nộp phần đã làm.'}
                </p>
                <div
                  className={cn(
                    'rounded-lg border p-3 text-[13px]',
                    red
                      ? 'border-danger-border bg-danger-soft text-danger-foreground'
                      : 'border-warning-border bg-warning-soft text-warning-foreground',
                  )}
                >
                  <p>Lý do: {lower(notice.reason)}</p>
                  <p>
                    Lúc {timeOf(notice.at)}
                    {withPhoto ? ' · đã chụp ảnh làm bằng chứng' : ''}
                    {red ? ` · đã báo cho ${teacher}` : ''}
                  </p>
                  {withPhoto && <p>Chỉ bạn và {teacher} xem được ảnh này.</p>}
                </div>
                {withPhoto && <EvidencePhoto violationId={notice.violationId} waitForUpload />}
                {red && (
                  <p className="text-[13px] text-subtle">
                    Nếu đây là nhầm lẫn, {teacher} có thể gỡ vi phạm này.
                  </p>
                )}
              </div>
            </AlertDialog.Description>
            <div className="mt-5 flex justify-end">
              <AlertDialog.Action asChild>
                <Button className="min-h-11">
                  {red ? 'Tôi đã hiểu, làm bài tiếp' : 'Đã hiểu'}
                </Button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        )}
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export interface ViolationRow {
  id: string;
  type: ViolationType;
  level: number;
  reason: string;
  at: string;
  hasEvidence: boolean;
}

/** Level 4 (and a stopped attempt opened again): the page that replaces the exam. */
export function StoppedPage({
  title,
  stoppedAt,
  submittedAt,
  answered,
  total,
  score,
  scoreHidden,
  violations,
  violationsError,
}: {
  title: string;
  stoppedAt: string | null;
  submittedAt: string | null;
  answered: number;
  total: number;
  score: { score: number; maxScore: number } | null;
  /** Why there is no score: the session never shows it, or only once it has ended. */
  scoreHidden: 'never' | 'later';
  violations: ViolationRow[] | null;
  violationsError: { message: string; retry: () => void } | null;
}) {
  const terms = useTerms();
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4 p-4">
      <div className="flex flex-col items-start gap-2">
        <div className="flex w-full items-center justify-between">
          <Octagon aria-hidden="true" className="size-10 text-danger" />
          <ThemeToggle />
        </div>
        <h1 className="text-xl font-semibold">Bài thi đã dừng</h1>
        <p className="text-subtle">{title}</p>
        <p>
          {stoppedAt
            ? `Bạn vi phạm lần thứ 4 lúc ${timeOf(stoppedAt)} nên hệ thống đã dừng bài và tự nộp phần bạn đã làm.`
            : 'Bạn vi phạm lần thứ 4 nên hệ thống đã dừng bài và tự nộp phần bạn đã làm.'}
        </p>
      </div>
      <dl className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-3">
        <div className="rounded-xl border border-border bg-surface p-3">
          <dt className="text-[13px] text-subtle">Đã nộp lúc</dt>
          <dd className="font-semibold">{submittedAt ? timeOf(submittedAt) : '—'}</dd>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <dt className="text-[13px] text-subtle">Số câu đã làm</dt>
          <dd className="font-semibold tabular-nums">
            {answered}/{total}
          </dd>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <dt className="text-[13px] text-subtle">Điểm</dt>
          <dd className="font-semibold">
            {score
              ? `${score.score} / ${score.maxScore}`
              : scoreHidden === 'never'
                ? 'Ca thi này không hiện điểm'
                : 'Hiện sau khi ca thi kết thúc'}
          </dd>
        </div>
      </dl>
      <section
        aria-labelledby="violations-title"
        className="rounded-xl border border-border bg-surface p-4"
      >
        <h2 id="violations-title" className="font-semibold">
          Các lần vi phạm
        </h2>
        {violationsError ? (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-2">
            <span>Không tải được danh sách vi phạm ({violationsError.message}).</span>
            <Button variant="outline" className="min-h-11" onClick={violationsError.retry}>
              Thử lại
            </Button>
          </div>
        ) : violations === null ? (
          <p className="mt-2 text-subtle">Đang tải…</p>
        ) : violations.length === 0 ? (
          <p className="mt-2 text-subtle">Không còn vi phạm nào được tính.</p>
        ) : (
          <ul aria-label="Các lần vi phạm" className="mt-2 flex flex-col divide-y divide-border">
            {violations.map((violation) => (
              <li key={violation.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="tabular-nums text-subtle">{timeOf(violation.at)}</span>
                <span className="flex-1">{violation.reason}</span>
                <span
                  className={cn(
                    'rounded-full border px-2 py-0.5 text-xs font-medium',
                    violation.level === 1 && 'border-chip-border bg-chip text-chip-foreground',
                    violation.level === 2 &&
                      'border-warning bg-warning-soft text-warning-foreground',
                    violation.level >= 3 && 'border-danger bg-danger-soft text-danger-foreground',
                  )}
                >
                  {LEVEL_LABELS[violation.level]}
                </span>
                {violation.hasEvidence && (
                  <div className="basis-full">
                    <EvidencePhoto violationId={violation.id} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="rounded-lg border border-border bg-muted p-3 text-[13px]">
        Nếu có nhầm lẫn, hãy báo {lower(terms.teacher)} của lớp để được xem xét gỡ vi phạm và mở lại
        bài.
      </p>
      <Button asChild className="min-h-11 self-start">
        <Link to="/">Về trang chủ</Link>
      </Button>
    </div>
  );
}
