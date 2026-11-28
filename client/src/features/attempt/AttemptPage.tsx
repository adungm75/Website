import type { AttemptView, LearnerAnswer } from '@app/shared';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Flag,
  LayoutGrid,
  Moon,
  ShieldAlert,
  Sun,
  WifiOff,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { apiFetch, type ApiError } from '@/lib/api';
import { formatSchoolTime } from '@/lib/school-time';
import { anchored, serverNowOf, useServerNow, type ServerAnchor } from '@/lib/server-clock';
import { usePageTitle } from '@/lib/use-page-title';
import { QuestionView } from '../questions/QuestionView';
import { KIND_LABELS, kindOf } from '../questions/editor-model';
import { AnswerOutbox } from './answer-outbox';
import { useAutosave, type SaveState } from './use-autosave';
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

/** Only the timer re-renders every second, not the question under it. */
function Timer({
  deadlineAt,
  anchor,
  compact,
}: {
  deadlineAt: string;
  anchor: ServerAnchor;
  compact?: boolean;
}) {
  const left = new Date(deadlineAt).getTime() - useServerNow(anchor);
  return (
    <div
      role="timer"
      aria-label="Thời gian còn lại"
      className="flex flex-col items-center rounded-lg bg-primary-soft px-3 py-1 text-primary-strong"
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

function WarningChip({ count }: { count: number }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-chip-border bg-chip px-2 py-1 text-xs font-medium text-chip-foreground">
      <ShieldAlert aria-hidden="true" className="size-4" />
      Cảnh báo {count}/3
    </span>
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

  if (phone) {
    return (
      <div className="flex min-h-dvh flex-col bg-background pb-[calc(4.5rem+env(safe-area-inset-bottom))]">
        <header className="sticky top-0 z-10 border-b border-border bg-surface">
          {save.offline && <OfflineBanner />}
          {save.state.kind === 'error' && <SaveError message={save.state.message} />}
          <h1 className="sr-only">{attempt.title}</h1>
          <div className="flex items-center gap-2 px-3 py-2">
            <Timer deadlineAt={attempt.deadlineAt} anchor={attempt} compact />
            <SaveStatus save={save.state} pending={outbox.pendingCount > 0} compact />
            <div className="ml-auto flex items-center gap-1">
              {themeButton}
              <WarningChip count={attempt.violationCount} />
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
        <div className="flex-1 p-3">{questionCard}</div>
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
            <SubmitButton tall />
            <p className="text-center text-[13px] text-subtle">
              Bạn sẽ được hỏi lại một lần trước khi bài được nộp.
            </p>
          </SheetContent>
        </Sheet>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-10 border-b border-border bg-surface">
        {save.offline && <OfflineBanner />}
        {save.state.kind === 'error' && <SaveError message={save.state.message} />}
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-3 px-4 py-2">
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-semibold">{attempt.title}</h1>
            <p className="truncate text-[13px] text-subtle">
              {attempt.classroomName} · {questions.length} câu · Lần {attempt.attemptNo}/
              {attempt.maxAttempts}
            </p>
          </div>
          <SaveStatus save={save.state} pending={outbox.pendingCount > 0} />
          <WarningChip count={attempt.violationCount} />
          {themeButton}
          <Timer deadlineAt={attempt.deadlineAt} anchor={attempt} />
          <SubmitButton />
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
        </aside>
      </div>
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

/** Submitting comes with US-29; the button is already where the spec puts it. */
function SubmitButton({ tall = false }: { tall?: boolean }) {
  return <Button className={tall ? 'h-12 w-full' : ''}>Nộp bài</Button>;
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

  if (!attempt.isSuccess) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
        <h1 className="text-xl font-semibold">Làm bài</h1>
        {attempt.isError ? <LoadError what="bài làm" query={attempt} /> : <ListSkeleton />}
      </div>
    );
  }
  if (attempt.data.status !== 'dang_lam') {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-start gap-4 p-4">
        <h1 className="text-xl font-semibold">{attempt.data.title}</h1>
        <p>Bài làm này đã được nộp.</p>
        <Button asChild variant="outline">
          <Link to="/lich-thi">Về lịch thi</Link>
        </Button>
      </div>
    );
  }
  return <ExamScreen attempt={attempt.data} />;
}
