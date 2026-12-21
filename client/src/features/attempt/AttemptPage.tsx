import {
  attemptUpdatedSchema,
  cameraUseOf,
  type CameraType,
  violationNoticeSchema,
  type AttemptResult,
  type AttemptView,
  type AttemptViolations,
  type LearnerAnswer,
  type SubmitResult,
  type ViolationNotice,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Info,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Flag,
  LayoutGrid,
  Moon,
  Sun,
  WifiOff,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { ApiError, apiFetch } from '@/lib/api';
import { formatSchoolTime } from '@/lib/school-time';
import { anchored, serverNowOf, useServerNow, type ServerAnchor } from '@/lib/server-clock';
import { useRealtimeEvent } from '@/lib/realtime';
import { usePageTitle } from '@/lib/use-page-title';
import { QuestionView } from '../questions/QuestionView';
import { KIND_LABELS, kindOf } from '../questions/editor-model';
import { AnswerOutbox } from './answer-outbox';
import { useAutosave, type SaveState } from './use-autosave';
import { cameraChosen } from './camera/camera-choice';
import { CameraCard, CameraLine } from './camera/CameraPanel';
import { cameraWorking } from './camera/camera-status';
import { useCamera } from './camera/use-camera';
import { useFullscreen, useProctoring, useMobileGuard } from './use-proctoring';
import { StoppedPage, ViolationDialog, ViolationToast, WarningChip } from './ViolationAlerts';
import {
  cellState,
  formatRemaining,
  isAnswered,
  optionForKey,
  type AttemptQuestion,
  type CellState,
} from './attempt-model';

const CELL_STYLE: Record<CellState, string> = {
  da_lam: 'border border-primary bg-primary text-primary-foreground',
  chua_lam: 'border border-border-strong bg-surface',
  danh_dau: 'border-[3px] border-warning bg-surface',
  dang_xem: 'border-[3px] border-foreground bg-surface font-semibold',
};
const CELL_LABEL: Record<CellState, string> = {
  da_lam: 'đã làm',
  chua_lam: 'chưa làm',
  danh_dau: 'đánh dấu xem lại',
  dang_xem: 'đang xem',
};

const points = (value: number) => `${String(value).replace('.', ',')} điểm`;

/** Light or dark, for the whole exam page (docs/ui.md 10.1; US-27 criterion 6). */
const THEME_KEY = 'examTheme';

function useExamTheme() {
  const [dark, setDark] = useState(() => {
    try {
      return window.localStorage.getItem(THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      window.localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
    } catch {
      // Not remembered: the page still switches.
    }
    return () => document.documentElement.classList.remove('dark');
  }, [dark]);
  return [dark, () => setDark((value) => !value)] as const;
}

const FIVE_MINUTES = 5 * 60_000;
/** A submit that hangs is given up after this, and tried again. */
const SUBMIT_TIMEOUT_MS = 10_000;
/** How often a submit at time-up is tried again until it goes through. */
const SUBMIT_RETRY_MS = 5_000;

/** Only the timer re-renders every second, not the question under it. */
function Timer({
  deadlineAt,
  anchor,
  compact,
  onFiveMinutes,
  onTimeUp,
}: {
  deadlineAt: string;
  anchor: ServerAnchor;
  compact?: boolean;
  onFiveMinutes?: () => void;
  onTimeUp?: () => void;
}) {
  const left = new Date(deadlineAt).getTime() - useServerNow(anchor);
  const short = left <= FIVE_MINUTES;
  const over = left <= 0;
  const latest = useRef({ onFiveMinutes, onTimeUp });
  // Opened with less than 5 minutes left: no "Còn 5 phút", it would not be true.
  const [shortOnOpen] = useState(short);
  useEffect(() => {
    latest.current = { onFiveMinutes, onTimeUp };
  });
  // Each once, when the moment comes (US-29 criteria 2 and 3).
  useEffect(() => {
    if (short && !over && !shortOnOpen) latest.current.onFiveMinutes?.();
  }, [short, over, shortOnOpen]);
  useEffect(() => {
    if (over) latest.current.onTimeUp?.();
  }, [over]);
  return (
    <div
      role="timer"
      aria-label="Thời gian còn lại"
      data-warning={short || undefined}
      className={`flex flex-col items-center rounded-lg px-3 py-1 ${
        short
          ? 'border border-warning-border bg-warning-soft text-warning-foreground'
          : 'bg-primary-soft text-primary-strong'
      }`}
    >
      <span className="text-[11px] leading-none">Còn lại</span>
      <span
        aria-live="off"
        className={`font-bold tabular-nums ${compact ? 'text-lg leading-6' : 'text-[22px] leading-7'}`}
      >
        {formatRemaining(left)}
      </span>
    </div>
  );
}

function Palette({
  questions,
  answers,
  flagged,
  current,
  columns,
  onPick,
}: {
  questions: AttemptQuestion[];
  answers: Map<string, LearnerAnswer>;
  flagged: Set<string>;
  current: number;
  columns: 5 | 6;
  onPick: (index: number) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <ol className={`grid gap-1.5 ${columns === 5 ? 'grid-cols-5' : 'grid-cols-6'}`}>
        {questions.map((question, index) => {
          const state = cellState(
            index,
            current,
            isAnswered(answers.get(question.id)),
            flagged.has(question.id),
          );
          return (
            <li key={question.id}>
              <button
                type="button"
                onClick={() => onPick(index)}
                aria-label={`Câu ${index + 1}, ${CELL_LABEL[state]}`}
                aria-current={index === current ? 'step' : undefined}
                data-state={state}
                className={`w-full rounded-md tabular-nums ${columns === 5 ? 'h-9' : 'h-11'} ${CELL_STYLE[state]}`}
              >
                {index + 1}
              </button>
            </li>
          );
        })}
      </ol>
      <ul className="grid grid-cols-2 gap-1 text-xs text-subtle">
        {(['da_lam', 'chua_lam', 'danh_dau', 'dang_xem'] as const).map((state) => (
          <li key={state} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`size-3.5 rounded-sm ${CELL_STYLE[state]}`} />
            {CELL_LABEL[state][0]!.toUpperCase() + CELL_LABEL[state].slice(1)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The exam being taken: one question per page, on a computer or a phone (H4, US-27). */
function ExamScreen({ attempt }: { attempt: AttemptView & ServerAnchor }) {
  const { questions } = attempt;
  const phone = attempt.device === 'dien_thoai';
  const cardRef = useRef<HTMLElement>(null);
  const [dark, toggleTheme] = useExamTheme();
  const [current, setCurrent] = useState(0);
  // The device's copy first: answers given offline or not yet sent before a reload win when
  // they are newer than the server's (US-28 criterion 3).
  const [outbox] = useState(() => new AnswerOutbox(attempt.id));
  const [initial] = useState(() => outbox.merge(attempt.answers));
  const [answers, setAnswers] = useState(
    () => new Map([...initial].map(([id, item]) => [id, item.response])),
  );
  const [flagged, setFlagged] = useState(
    () => new Set([...initial].filter(([, item]) => item.flagged).map(([id]) => id)),
  );
  const save = useAutosave(attempt.id, outbox);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [phase, setPhase] = useState<'working' | 'time_up_sending' | 'time_up_done'>('working');
  // Violations (US-33): counted by the server alone, shown here as they come.
  const [violationCount, setViolationCount] = useState(attempt.violationCount);
  // Extra minutes from the teacher (US-36) move the deadline while the page is open.
  const [deadlineAt, setDeadlineAt] = useState(attempt.deadlineAt);
  const [toast, setToast] = useState<ViolationNotice | null>(null);
  const [alertNotice, setAlertNotice] = useState<ViolationNotice | null>(null);
  const [stopped, setStopped] = useState<{ at: string | null } | null>(null);
  useRealtimeEvent('attempt:violation', (payload) => {
    const parsed = violationNoticeSchema.safeParse(payload);
    if (!parsed.success || parsed.data.attemptId !== attempt.id) return;
    const notice = parsed.data;
    setViolationCount(notice.count);
    if (notice.level === 1) setToast(notice);
    else if (notice.level < 4) setAlertNotice(notice);
    else setStopped({ at: notice.at });
  });
  useRealtimeEvent('attempt:updated', (payload) => {
    const parsed = attemptUpdatedSchema.safeParse(payload);
    if (!parsed.success || parsed.data.attemptId !== attempt.id) return;
    setViolationCount(parsed.data.count);
    if (parsed.data.status === 'bi_dung') setStopped((before) => before ?? { at: null });
    if (parsed.data.status === 'dang_lam') {
      // Reopened by the teacher while the stopped page was shown: back to the exam (US-36).
      setStopped(null);
      if (parsed.data.deadlineAt) setDeadlineAt(parsed.data.deadlineAt);
    }
  });
  const working = phase === 'working' && !stopped;
  // The camera (US-38): required on a computer, or turned on by the learner at H3.
  const cameraUse = cameraUseOf(attempt.proctoring, attempt.device);
  const [cameraWanted] = useState(
    () => cameraUse === 'required' || (cameraUse === 'optional' && cameraChosen(attempt.sessionId)),
  );
  // Each reported event sends the answers at once: if it is the 4th violation, they are in.
  // Camera and browser events share the same evidence flow.
  const reportRef = useRef<((type: CameraType) => void) | null>(null);
  const camera = useCamera(
    attempt.device,
    working && cameraWanted,
    (type) => {
      if (type === '11')
        setNotice('Camera có thể đã thấy điện thoại. Hãy đưa điện thoại ra khỏi khung hình.');
      reportRef.current?.(type);
    },
    undefined,
    attempt.proctoring.thresholds,
    attempt.proctoring.phoneDetection,
  );
  const report = useProctoring(
    attempt,
    working,
    () => void save.flush(),
    cameraUse === 'off' ? undefined : camera,
  );
  useEffect(() => {
    reportRef.current = report;
  });
  const fullscreen = useFullscreen(attempt, working);
  const reduced = useMobileGuard(
    working && attempt.device === 'dien_thoai' && attempt.proctoring.enabled,
    report,
  );
  const done = async (method: 'nguoi_hoc' | 'het_gio') => {
    outbox.clear();
    await queryClient.invalidateQueries({ queryKey: ['schedule'] });
    // Time up: the page says so before anything else (US-29 criterion 3).
    if (method === 'het_gio') return setPhase('time_up_done');
    queryClient.removeQueries({ queryKey: ['attempt', attempt.id] });
    await navigate(`/ket-qua/${attempt.id}`, { replace: true });
  };
  const submit = useMutation({
    mutationFn: async (method: 'nguoi_hoc' | 'het_gio') => {
      // A half-dead connection must not hold the submit forever.
      const controller = new AbortController();
      const timer = window.setTimeout(
        () => controller.abort(new DOMException('Hết thời gian chờ', 'TimeoutError')),
        SUBMIT_TIMEOUT_MS,
      );
      try {
        return await apiFetch<SubmitResult>(`/attempts/${attempt.id}/submit`, {
          method: 'POST',
          // The answers not sent yet go with it.
          body: { method, ...(outbox.batch() ?? {}) },
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timer);
      }
    },
    onSuccess: (_result, method) => done(method),
    onError: (error, method) => {
      // Already submitted (another tab, or the server after the grace minute): done as well.
      if (error instanceof ApiError && error.code === 'ATTEMPT_CLOSED') return done(method);
      setConfirming(false);
    },
  });
  const latestSubmit = useRef(submit);
  useEffect(() => {
    latestSubmit.current = submit;
  });
  const submitNow = (method: 'nguoi_hoc' | 'het_gio') => {
    if (!latestSubmit.current.isPending) latestSubmit.current.mutate(method);
  };
  const timeIsUp = () => {
    setPhase('time_up_sending');
    submitNow('het_gio');
  };
  // Time is up and the submit has not gone through: try again every few seconds and as soon as
  // the network is back, until it does.
  useEffect(() => {
    if (phase !== 'time_up_sending') return;
    const retry = () => {
      if (!latestSubmit.current.isPending) latestSubmit.current.mutate('het_gio');
    };
    const timer = window.setInterval(retry, SUBMIT_RETRY_MS);
    window.addEventListener('online', retry);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', retry);
    };
  }, [phase]);
  const unanswered =
    questions.length - questions.filter((item) => isAnswered(answers.get(item.id))).length;
  /** Written on the device at once, sent with the next batch. */
  const keep = (questionId: string, response: LearnerAnswer | undefined, isFlagged: boolean) => {
    // A flag alone waits for an answer: the server keeps flags with answers.
    if (!response) return;
    outbox.record(questionId, {
      response,
      savedAt: new Date(serverNowOf(attempt)).toISOString(),
      flagged: isFlagged,
    });
  };
  const [paletteOpen, setPaletteOpen] = useState(false);
  const question = questions[current]!;
  const answeredCount = questions.filter((item) => isAnswered(answers.get(item.id))).length;

  const go = (index: number) => {
    const next = Math.min(questions.length - 1, Math.max(0, index));
    if (next === current) return;
    // Changing question sends what is pending (section 8.6).
    void save.flush();
    setCurrent(next);
    // The focused option of the old question is gone: focus goes to the new question.
    requestAnimationFrame(() => cardRef.current?.focus());
  };
  const answer = (value: LearnerAnswer) => {
    setAnswers((map) => new Map(map).set(question.id, value));
    keep(question.id, value, flagged.has(question.id));
  };
  const toggleFlag = () => {
    const next = new Set(flagged);
    if (!next.delete(question.id)) next.add(question.id);
    setFlagged(next);
    keep(question.id, answers.get(question.id), next.has(question.id));
  };

  // Keyboard on a computer (section 10.5): ←/→ move, 1–4 or A–D pick an option. The handler
  // is read through a ref so the listener is added once.
  const onKey = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    // A violation dialog holds the exam until the learner says they understood (section 10.7).
    if (alertNotice || fullscreen.asking || reduced) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (
      ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName) &&
      !(target as HTMLInputElement).type?.match(/radio|checkbox/)
    )
      return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      // Not also the browser's own move to the next radio of the question.
      event.preventDefault();
      return go(current + (event.key === 'ArrowLeft' ? -1 : 1));
    }
    if (question.type !== 'mot_dap_an' && question.type !== 'nhieu_dap_an') return;
    const options = (question.content as { options: { id: string }[] }).options;
    const index = optionForKey(event.key, options.length);
    if (index === undefined) return;
    event.preventDefault();
    const id = options[index]!.id;
    if (question.type === 'mot_dap_an') return answer({ choice: id });
    const chosen = (answers.get(question.id) as { choices?: string[] } | undefined)?.choices ?? [];
    answer({
      choices: options
        .map((option) => option.id)
        .filter((option) => (option === id ? !chosen.includes(id) : chosen.includes(option))),
    });
  };
  const keyHandler = useRef(onKey);
  useEffect(() => {
    keyHandler.current = onKey;
  });
  useEffect(() => {
    if (phone) return;
    const listener = (event: KeyboardEvent) => keyHandler.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [phone]);

  const header = (
    <div className="flex items-center gap-2">
      <p className="text-sm font-medium">
        Câu {current + 1}
        {!phone && ` / ${questions.length}`}
      </p>
      <span className="rounded-full border border-chip-border bg-chip px-2 py-0.5 text-xs font-medium text-chip-foreground">
        {KIND_LABELS[kindOf({ type: question.type, ...(question.content as { mode?: string }) })]} ·{' '}
        {points(question.points)}
      </span>
      <Button
        variant={flagged.has(question.id) ? 'outline' : 'ghost'}
        size={phone ? 'icon' : 'default'}
        className={`ml-auto ${flagged.has(question.id) ? 'border-warning text-warning-foreground' : ''}`}
        aria-pressed={flagged.has(question.id)}
        aria-label={phone ? `Đánh dấu xem lại câu ${current + 1}` : undefined}
        onClick={toggleFlag}
      >
        <Flag aria-hidden="true" fill={flagged.has(question.id) ? 'currentColor' : 'none'} />
        {!phone && (flagged.has(question.id) ? 'Đã đánh dấu' : 'Đánh dấu xem lại')}
      </Button>
    </div>
  );

  const questionCard = (
    <section
      ref={cardRef}
      tabIndex={-1}
      aria-label={`Câu ${current + 1}`}
      className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-4 outline-none md:p-6"
    >
      {header}
      <QuestionView
        key={question.id}
        question={{ type: question.type, content: question.content as never }}
        answer={answers.get(question.id)}
        onAnswer={answer}
        large
      />
      {!phone && (
        <div className="flex justify-between gap-2 pt-2">
          <Button variant="outline" disabled={current === 0} onClick={() => go(current - 1)}>
            <ChevronLeft aria-hidden="true" />
            Câu trước
          </Button>
          <Button
            variant="outline"
            disabled={current === questions.length - 1}
            onClick={() => go(current + 1)}
          >
            Câu sau
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      )}
    </section>
  );

  const themeButton = (
    <Button
      variant="ghost"
      size="icon"
      aria-label={dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
      onClick={toggleTheme}
    >
      {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </Button>
  );

  if (stopped) {
    return (
      <StoppedScreen
        attempt={attempt}
        stoppedAt={stopped.at}
        onShown={() => {
          outbox.clear();
          void queryClient.invalidateQueries({ queryKey: ['schedule'] });
        }}
      />
    );
  }

  if (phase === 'time_up_sending') {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-start gap-4 p-6">
        <h1 className="text-xl font-semibold">{attempt.title}</h1>
        <p role="status" className="text-lg font-medium">
          Hết giờ. Đang nộp bài…
        </p>
        {submit.isError && (
          <p className="text-subtle">
            Chưa nộp được ({submit.error.message}). Trang tự thử lại; đáp án vẫn được giữ trên máy.
          </p>
        )}
      </div>
    );
  }
  if (phase === 'time_up_done') {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-start gap-4 p-6">
        <h1 className="text-xl font-semibold">{attempt.title}</h1>
        <p role="alert" className="text-lg font-medium">
          Hết giờ, bài đã được nộp tự động.
        </p>
        <Button asChild>
          <Link to={`/ket-qua/${attempt.id}`}>Xem kết quả</Link>
        </Button>
      </div>
    );
  }

  if (fullscreen.asking || reduced)
    return (
      <div className="grid min-h-dvh place-items-center bg-background p-4">
        <section
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="exam-guard"
          className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-border bg-surface p-6 text-center shadow-lg"
        >
          <Timer
            deadlineAt={deadlineAt}
            anchor={attempt}
            onFiveMinutes={() => setNotice('Còn 5 phút')}
            onTimeUp={timeIsUp}
          />
          <h1 id="exam-guard" className="text-xl font-semibold">
            {fullscreen.left
              ? 'Bạn đã thoát chế độ toàn màn hình'
              : fullscreen.asking
                ? 'Yêu cầu toàn màn hình'
                : 'Hãy mở rộng cửa sổ thi'}
          </h1>
          <p>Đóng cửa sổ nổi hoặc chế độ chia màn hình và quay lại bài thi. Đồng hồ vẫn chạy.</p>
          <WarningChip count={violationCount} />
          {fullscreen.failed && (
            <p role="alert">
              Không thể bật toàn màn hình. Hãy kiểm tra quyền trình duyệt hoặc đổi thiết bị.
            </p>
          )}
          {fullscreen.asking && (
            <Button onClick={fullscreen.enter}>
              {fullscreen.left ? 'Vào lại toàn màn hình' : 'Vào toàn màn hình'}
            </Button>
          )}
        </section>
      </div>
    );
  if (phone) {
    return (
      <div className="flex min-h-dvh flex-col bg-background pb-[calc(4.5rem+env(safe-area-inset-bottom))]">
        <header className="sticky top-0 z-10 border-b border-border bg-surface">
          {save.offline && <OfflineBanner />}
          {save.state.kind === 'error' && <SaveError message={save.state.message} />}
          {submit.isError &&
            !(submit.error instanceof ApiError && submit.error.code === 'ATTEMPT_CLOSED') && (
              <SubmitError message={submit.error.message} onRetry={() => setConfirming(true)} />
            )}
          <h1 className="sr-only">{attempt.title}</h1>
          <div className="flex items-center gap-2 px-3 py-2">
            <Timer
              deadlineAt={deadlineAt}
              anchor={attempt}
              compact
              onFiveMinutes={() => setNotice('Còn 5 phút')}
              onTimeUp={timeIsUp}
            />
            <SaveStatus save={save.state} pending={outbox.pendingCount > 0} compact />
            <div className="ml-auto flex items-center gap-1">
              {themeButton}
              <WarningChip count={violationCount} />
            </div>
          </div>
          <div
            role="progressbar"
            aria-label="Tiến độ làm bài"
            aria-valuemin={0}
            aria-valuemax={questions.length}
            aria-valuenow={answeredCount}
            className="h-1 bg-muted"
          >
            <div
              className="h-full bg-primary"
              style={{ width: `${(answeredCount / questions.length) * 100}%` }}
            />
          </div>
        </header>
        <div className="flex-1 p-3">
          {questionCard}
          {cameraUse !== 'off' && <CameraLine status={camera.status} onRetry={camera.retry} />}
        </div>
        <nav
          aria-label="Chuyển câu"
          className="fixed inset-x-0 bottom-0 z-10 flex items-center gap-2 border-t border-border bg-surface px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
        >
          <Button
            variant="outline"
            className="size-12 shrink-0"
            aria-label="Câu trước"
            disabled={current === 0}
            onClick={() => go(current - 1)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button variant="outline" className="h-12 flex-1" onClick={() => setPaletteOpen(true)}>
            <LayoutGrid aria-hidden="true" />
            Câu {current + 1}/{questions.length} · Bảng câu hỏi
          </Button>
          <Button
            className="size-12 shrink-0"
            aria-label="Câu sau"
            disabled={current === questions.length - 1}
            onClick={() => go(current + 1)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </nav>
        <Sheet open={paletteOpen} onOpenChange={setPaletteOpen}>
          <SheetContent
            side="bottom"
            className="max-h-[85dvh] gap-3 overflow-y-auto rounded-t-2xl p-4"
          >
            <SheetTitle>Bảng câu hỏi</SheetTitle>
            <SheetDescription>
              Đã làm {answeredCount}/{questions.length} · đánh dấu {flagged.size} câu
            </SheetDescription>
            <Palette
              questions={questions}
              answers={answers}
              flagged={flagged}
              current={current}
              columns={6}
              onPick={(index) => {
                go(index);
                setPaletteOpen(false);
              }}
            />
            <hr className="border-border" />
            <Button
              className="h-12 w-full"
              disabled={submit.isPending}
              onClick={() => {
                setPaletteOpen(false);
                setConfirming(true);
              }}
            >
              Nộp bài
            </Button>
            <p className="text-center text-[13px] text-subtle">
              Bạn sẽ được hỏi lại một lần trước khi bài được nộp.
            </p>
          </SheetContent>
        </Sheet>
        <Notice text={toast || alertNotice ? null : notice} onDone={() => setNotice(null)} />
        <ViolationToast notice={toast} onDone={() => setToast(null)} />
        <ViolationDialog
          notice={alertNotice}
          onClose={() => setAlertNotice(null)}
          withPhoto={cameraWorking(camera.status)}
        />
        <SubmitDialogs
          confirming={confirming}
          setConfirming={setConfirming}
          unanswered={unanswered}
          flagged={flagged.size}
          busy={submit.isPending}
          onSubmit={() => submitNow('nguoi_hoc')}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-10 border-b border-border bg-surface">
        {save.offline && <OfflineBanner />}
        {save.state.kind === 'error' && <SaveError message={save.state.message} />}
        {submit.isError &&
          !(submit.error instanceof ApiError && submit.error.code === 'ATTEMPT_CLOSED') && (
            <SubmitError message={submit.error.message} onRetry={() => setConfirming(true)} />
          )}
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-3 px-4 py-2">
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-semibold">{attempt.title}</h1>
            <p className="truncate text-[13px] text-subtle">
              {attempt.classroomName} · {questions.length} câu · Lần {attempt.attemptNo}/
              {attempt.maxAttempts}
            </p>
          </div>
          <SaveStatus save={save.state} pending={outbox.pendingCount > 0} />
          <WarningChip count={violationCount} />
          {themeButton}
          <Timer
            deadlineAt={deadlineAt}
            anchor={attempt}
            onFiveMinutes={() => setNotice('Còn 5 phút')}
            onTimeUp={timeIsUp}
          />
          <Button disabled={submit.isPending} onClick={() => setConfirming(true)}>
            Nộp bài
          </Button>
        </div>
      </header>
      <div className="mx-auto grid w-full max-w-[1280px] flex-1 gap-4 p-4 min-[900px]:grid-cols-[minmax(0,1fr)_300px]">
        {questionCard}
        <aside className="flex flex-col gap-4">
          <section
            aria-labelledby="palette-title"
            className="rounded-xl border border-border bg-surface p-4"
          >
            <div className="mb-3 flex items-baseline justify-between">
              <h2 id="palette-title" className="font-semibold">
                Bảng câu hỏi
              </h2>
              <span className="text-[13px] text-subtle">
                {answeredCount}/{questions.length} đã làm
              </span>
            </div>
            <Palette
              questions={questions}
              answers={answers}
              flagged={flagged}
              current={current}
              columns={5}
              onPick={go}
            />
          </section>
          {cameraWanted && (
            <CameraCard
              status={camera.status}
              stream={camera.stream}
              online={!save.offline}
              onRetry={camera.retry}
            />
          )}
        </aside>
      </div>
      <Notice text={toast || alertNotice ? null : notice} onDone={() => setNotice(null)} />
      <ViolationToast notice={toast} onDone={() => setToast(null)} />
      <ViolationDialog
        notice={alertNotice}
        onClose={() => setAlertNotice(null)}
        withPhoto={cameraWorking(camera.status)}
      />
      <SubmitDialogs
        confirming={confirming}
        setConfirming={setConfirming}
        unanswered={unanswered}
        flagged={flagged.size}
        busy={submit.isPending}
        onSubmit={() => submitNow('nguoi_hoc')}
      />
    </div>
  );
}

/** "Đã lưu lúc hh:mm" next to the timer, or what is going on instead (section 10.6). */
function SaveStatus({
  save,
  pending,
  compact = false,
}: {
  save: SaveState;
  pending: boolean;
  compact?: boolean;
}) {
  const text =
    save.kind === 'saving'
      ? 'Đang lưu…'
      : save.kind === 'error'
        ? 'Chưa lưu được'
        : save.kind === 'closed'
          ? 'Bài đã kết thúc'
          : save.kind === 'saved' && !pending
            ? `${compact ? 'Đã lưu' : 'Đã lưu lúc'} ${formatSchoolTime(save.at).slice(0, 5)}`
            : pending
              ? 'Chưa gửi'
              : 'Chưa có thay đổi';
  return (
    // Not a live region: it changes every few seconds while the learner reads.
    <span
      data-testid="save-status"
      className="inline-flex items-center gap-1 text-[13px] text-subtle"
    >
      {save.kind === 'saved' && !pending && (
        <CircleCheck aria-hidden="true" className="size-4 text-success" />
      )}
      {text}
    </span>
  );
}

/** A save refused for another reason than the network: said once, with what to do. */
function SaveError({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="border-b border-danger-border bg-danger-soft px-4 py-2 text-[13px] text-danger-foreground"
    >
      {message}
    </div>
  );
}

/** At the top of the page while the network is down (US-28 criterion 4). */
function OfflineBanner() {
  return (
    <div
      role="alert"
      className="flex items-center gap-2 border-b border-warning-border bg-warning-soft px-4 py-2 text-[13px] text-warning-foreground"
    >
      <WifiOff aria-hidden="true" className="size-4 shrink-0" />
      Mất kết nối, đáp án vẫn được lưu trên máy.
    </div>
  );
}

/** "Còn 5 phút", shown for 5 seconds above the question (section 10.6). */
function Notice({ text, onDone }: { text: string | null; onDone: () => void }) {
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    if (!text) return;
    const timer = window.setTimeout(() => done.current(), 5000);
    return () => window.clearTimeout(timer);
  }, [text]);
  // Always in the page, so screen readers hear the text when it appears.
  return (
    <div role="status" aria-live="polite" data-testid="notice">
      {text && (
        <div className="fixed top-20 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-lg bg-foreground px-4 py-2 text-background shadow-lg">
          <Info aria-hidden="true" className="size-4" />
          {text}
        </div>
      )}
    </div>
  );
}

/** A submit that failed: said in the page, with a way to try again. */
function SubmitError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 border-b border-danger-border bg-danger-soft px-4 py-2 text-[13px] text-danger-foreground"
    >
      <span className="flex-1">Chưa nộp được bài: {message}</span>
      <Button variant="outline" onClick={onRetry}>
        Thử nộp lại
      </Button>
    </div>
  );
}

/** What asks once before an attempt is submitted. */
function SubmitDialogs({
  confirming,
  setConfirming,
  unanswered,
  flagged,
  busy,
  onSubmit,
}: {
  confirming: boolean;
  setConfirming: (open: boolean) => void;
  unanswered: number;
  flagged: number;
  busy: boolean;
  onSubmit: () => void;
}) {
  return (
    <>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Nộp bài?"
        description={
          <>
            Còn {unanswered} câu chưa làm · {flagged} câu đánh dấu xem lại. Nộp rồi thì không làm
            tiếp được.
          </>
        }
        confirmLabel="Nộp bài"
        cancelLabel="Làm tiếp"
        busy={busy}
        onConfirm={onSubmit}
      />
    </>
  );
}

/** The stopped page with what the server kept: every counted violation and the score. */
function StoppedScreen({
  attempt,
  stoppedAt,
  onShown,
}: {
  attempt: AttemptView;
  stoppedAt: string | null;
  onShown: () => void;
}) {
  const shown = useRef(onShown);
  useEffect(() => {
    shown.current();
  }, []);
  // Reopened by the teacher (US-36): the exam comes back, read afresh from the server.
  const queryClient = useQueryClient();
  useRealtimeEvent('attempt:updated', (payload) => {
    const parsed = attemptUpdatedSchema.safeParse(payload);
    if (!parsed.success || parsed.data.attemptId !== attempt.id) return;
    if (parsed.data.status === 'dang_lam') {
      void queryClient.invalidateQueries({ queryKey: ['attempt', attempt.id] });
    }
  });
  // What the server graded, not what the device still held when it stopped.
  const graded = useQuery<AttemptView, ApiError>({
    queryKey: ['attempt-stopped', attempt.id],
    queryFn: ({ signal }) => apiFetch<AttemptView>(`/attempts/${attempt.id}`, { signal }),
  });
  const answered = (graded.data ?? attempt).answers.filter((answer) =>
    isAnswered(answer.response as LearnerAnswer),
  ).length;
  const violations = useQuery<AttemptViolations, ApiError>({
    queryKey: ['attempt-violations', attempt.id],
    queryFn: ({ signal }) =>
      apiFetch<AttemptViolations>(`/attempts/${attempt.id}/violations`, { signal }),
    // The photo of the last violation is sent just after it: read the list again a few times.
    refetchInterval: (query) => (query.state.dataUpdateCount < 3 ? 4000 : false),
  });
  const result = useQuery<Pick<AttemptResult, 'score' | 'maxScore' | 'level'>, ApiError>({
    queryKey: ['result', attempt.id],
    queryFn: ({ signal }) => apiFetch(`/attempts/${attempt.id}/result`, { signal }),
    retry: false,
  });
  const rows = violations.data?.violations ?? null;
  const last = rows?.find((row) => row.level === 4);
  const score =
    result.data && result.data.score !== null && result.data.maxScore !== null
      ? { score: result.data.score, maxScore: result.data.maxScore }
      : null;
  return (
    <StoppedPage
      title={attempt.title}
      stoppedAt={stoppedAt ?? last?.at ?? null}
      submittedAt={attempt.submittedAt ?? stoppedAt ?? last?.at ?? null}
      answered={answered}
      total={attempt.questions.length}
      score={score}
      scoreHidden={result.data?.level === 'khong' && result.data.score === null ? 'never' : 'later'}
      violations={rows}
      violationsError={
        violations.isError
          ? { message: violations.error.message, retry: () => void violations.refetch() }
          : null
      }
    />
  );
}

/** H4 `/lam-bai/:attemptId`. */
export function AttemptPage() {
  const id = String(useParams().attemptId);
  const attempt = useQuery<AttemptView & ServerAnchor, ApiError>({
    queryKey: ['attempt', id],
    queryFn: async ({ signal }) =>
      anchored(await apiFetch<AttemptView>(`/attempts/${id}`, { signal })),
    // Opened again later (Làm tiếp): the cached copy would carry old answers and an old count.
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
  usePageTitle(attempt.data?.title ?? 'Làm bài');

  const owner = useQuery<boolean, ApiError>({
    queryKey: ['attempt-owner', id],
    queryFn: async ({ signal }) => {
      await apiFetch<void>(`/attempts/${id}/owner`, { signal });
      return true;
    },
    enabled: (query) =>
      attempt.data?.status === 'dang_lam' && query.state.error?.code !== 'ATTEMPT_MOVED',
    refetchInterval: 10000,
    retry: false,
    gcTime: 0,
  });
  useRealtimeEvent('attempt:transferred', (payload) => {
    if ((payload as { attemptId?: string })?.attemptId === id)
      void owner.refetch({ cancelRefetch: true });
  });
  useEffect(() => {
    if (owner.error?.code === 'ATTEMPT_MOVED' || attempt.error?.code === 'ATTEMPT_MOVED') {
      new AnswerOutbox(id).clear();
    }
  }, [id, owner.error, attempt.error]);
  if (owner.error?.code === 'ATTEMPT_MOVED' || attempt.error?.code === 'ATTEMPT_MOVED')
    return (
      <main className="grid min-h-dvh place-content-center gap-4 p-5 text-center">
        <h1 className="text-xl font-semibold">Phiên làm bài đã kết thúc</h1>
        <p>Bài thi đã chuyển sang phiên khác. Các câu trả lời đã lưu vẫn được giữ nguyên.</p>
        <Button asChild>
          <Link to="/lich-thi">Về lịch thi</Link>
        </Button>
      </main>
    );

  if (!attempt.isSuccess) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
        <h1 className="text-xl font-semibold">Làm bài</h1>
        {attempt.isError ? <LoadError what="bài làm" query={attempt} /> : <ListSkeleton />}
      </div>
    );
  }
  if (attempt.data.status === 'bi_dung') {
    return (
      <StoppedScreen
        attempt={attempt.data}
        stoppedAt={null}
        onShown={() => new AnswerOutbox(attempt.data.id).clear()}
      />
    );
  }
  if (attempt.data.status !== 'dang_lam') {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-start gap-4 p-4">
        <h1 className="text-xl font-semibold">{attempt.data.title}</h1>
        <p>Bài làm này đã được nộp.</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to={`/ket-qua/${attempt.data.id}`}>Xem kết quả</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/lich-thi">Về lịch thi</Link>
          </Button>
        </div>
      </div>
    );
  }
  // A new deadline from the server (a reopened attempt) starts the exam screen afresh.
  return (
    <ExamScreen key={`${attempt.data.id}:${attempt.data.deadlineAt}`} attempt={attempt.data} />
  );
}
