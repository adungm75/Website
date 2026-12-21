import {
  filterMonitor,
  MONITOR_FILTERS,
  monitorEventSchema,
  monitorStateOf,
  monitorSummary,
  needsAttention,
  sortByRisk,
  type AttemptActionResult,
  type MonitorEvent,
  type MonitorFilter,
  type MonitorLearner,
  type MonitorSnapshot,
  type MonitorState,
  type MonitorViolation,
  type PushConfig,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, List, Users } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { EvidencePhoto } from '@/components/EvidencePhoto';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { apiFetch, type ApiError } from '@/lib/api';
import { beep, unlockSound } from '@/lib/beep';
import { currentPush, disablePush, enablePush, pushSupport } from '@/lib/push';
import { realtime, useRealtimeEvent } from '@/lib/realtime';
import { formatSchoolClock } from '@/lib/school-time';
import { anchored, serverNowOf, type ServerAnchor } from '@/lib/server-clock';
import { lower } from '@/lib/terms';
import { usePageTitle } from '@/lib/use-page-title';
import { cn } from '@/lib/utils';
import { useMediaQuery } from './use-media-query';

type Snapshot = MonitorSnapshot & ServerAnchor;

const timeOf = formatSchoolClock;
const DEVICE: Record<string, string> = { may_tinh: 'Máy tính', dien_thoai: 'Điện thoại' };
const LEVEL: Record<number, string> = { 1: 'Nhắc nhở', 2: 'Cảnh báo', 3: 'Báo đỏ', 4: 'Dừng bài' };
const FILTER_LABELS: Record<MonitorFilter, string> = {
  tat_ca: 'Tất cả',
  can_chu_y: 'Cần chú ý',
  bi_dung: 'Bị dừng',
  da_nop: 'Đã nộp',
};

/** Two letters: the first of the first word and of the last (section 10.8). */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/);
  return (
    (words[0]?.[0] ?? '') + (words.length > 1 ? (words.at(-1)?.[0] ?? '') : '')
  ).toUpperCase();
}

/** The chip of a card: always words, never colour alone. */
function chipOf(row: MonitorLearner, now: number): { text: string; className: string } {
  const state = monitorStateOf(row);
  switch (state) {
    case 'bi_dung':
      return {
        text: 'Bị dừng · 4 vi phạm',
        className: 'border-danger-foreground bg-danger-foreground text-background',
      };
    case 'bao_do':
      return { text: 'Báo đỏ 3/3', className: 'border-danger bg-danger text-background' };
    case 'canh_bao':
      return {
        text: 'Cảnh báo 2/3',
        className: 'border-warning bg-warning-soft text-warning-foreground',
      };
    case 'mat_ket_noi':
      return {
        text: lostFor(row, now),
        className: 'border-dashed border-border-strong bg-muted text-subtle',
      };
    case 'nhac_nho':
      return { text: 'Nhắc nhở 1/3', className: 'border-chip-border bg-chip text-chip-foreground' };
    case 'binh_thuong':
      return { text: 'Bình thường', className: 'border-success bg-success-soft text-foreground' };
    case 'da_nop':
      return {
        text: `Đã nộp ${row.submittedAt ? timeOf(row.submittedAt) : ''}`.trim(),
        className: 'border-primary bg-primary-soft text-primary-strong',
      };
    case 'chua_vao':
      return { text: 'Chưa vào', className: 'border-border bg-muted text-subtle' };
  }
}

/** "Mất kết nối 2 phút" (section 10.8), from the last heartbeat. */
function lostFor(row: MonitorLearner, now: number): string {
  if (!row.lastSeenAt) return 'Mất kết nối';
  const minutes = Math.floor((now - Date.parse(row.lastSeenAt)) / 60_000);
  return minutes >= 1 ? `Mất kết nối ${minutes} phút` : 'Mất kết nối';
}

/** Newest first, each event once. */
function mergeEvents(before: MonitorEvent[], more: MonitorEvent[]): MonitorEvent[] {
  const seen = new Map(before.map((event) => [eventKey(event), event]));
  for (const event of more) seen.set(eventKey(event), event);
  return [...seen.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
}

const CARD_STYLE: Partial<Record<MonitorState, string>> = {
  bi_dung: 'border-danger-border',
  bao_do: 'border-2 border-danger bg-danger-soft',
  canh_bao: 'border-warning bg-warning-soft',
  mat_ket_noi: 'border-dashed border-border-strong',
  da_nop: 'bg-muted',
};

/** What "Sự kiện mới" says of an event, after the learner's name. */
function describe(event: MonitorEvent): string {
  switch (event.kind) {
    case 'violation':
      return `${lower(event.reason ?? 'vi phạm')}, chuyển sang ${lower(LEVEL[event.level ?? 1]!)} ${event.count ?? 0}/3`;
    case 'stopped':
      return `${lower(event.reason ?? 'vi phạm')}, bị dừng bài ở lần vi phạm thứ 4`;
    case 'started':
      return 'đã vào thi';
    case 'submitted':
      return 'đã nộp bài';
    case 'signal_lost':
      return 'mất kết nối, các câu đã lưu vẫn còn';
    case 'updated':
      return event.reason ?? 'bài làm được cập nhật';
  }
}

const eventKey = (event: MonitorEvent) => `${event.kind}:${event.attemptId}:${event.at}`;

/** The photo of a violation, loaded only when the teacher asks for it (US-39). */
function EvidenceToggle({ violation }: { violation: MonitorViolation }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="mt-1 flex flex-col items-start gap-1">
      <Button
        variant="outline"
        size="sm"
        className="min-h-11"
        aria-expanded={shown}
        aria-label={`${shown ? 'Ẩn' : 'Xem'} ảnh bằng chứng lúc ${timeOf(violation.at)}`}
        onClick={() => setShown((value) => !value)}
      >
        {shown ? 'Ẩn ảnh' : 'Xem ảnh'}
      </Button>
      {shown && <EvidencePhoto violationId={violation.id} />}
    </span>
  );
}

/** G8 `/gv/ca-thi/:id/giam-sat` (US-34, US-35); a fresh page for each session. */
export function MonitorPage() {
  const id = String(useParams().id);
  return <MonitorScreen key={id} id={id} />;
}

function MonitorScreen({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const wide = useMediaQuery('(min-width: 900px)');
  const snapshot = useQuery<Snapshot, ApiError>({
    queryKey: ['monitor', id],
    queryFn: async ({ signal }) =>
      anchored(await apiFetch<MonitorSnapshot>(`/sessions/${id}/monitor`, { signal })),
    // Live events refresh it at once; this catches what no event says (a lost signal ending).
    refetchInterval: 15_000,
  });
  usePageTitle(snapshot.data ? `Giám sát · ${snapshot.data.session.title}` : 'Giám sát trực tiếp');

  const [sound, setSound] = useRememberedSound();
  // Browsers let a page make sound only after a click: the first one on the page unlocks it.
  useEffect(() => {
    window.addEventListener('pointerdown', unlockSound, { once: true });
    return () => window.removeEventListener('pointerdown', unlockSound);
  }, []);
  const soundOn = useRef(sound);
  useEffect(() => {
    soundOn.current = sound;
  });

  // Events heard live; shown together with the snapshot's, so none is lost after a reconnection.
  const [heard, setHeard] = useState<MonitorEvent[]>([]);

  // Several events at once ask for one refresh, not one each that cancels the last.
  const refresh = (attemptId?: string) => {
    void queryClient.invalidateQueries({ queryKey: ['monitor', id] }, { cancelRefetch: false });
    if (attemptId) {
      void queryClient.invalidateQueries(
        { queryKey: ['monitor-violations', attemptId] },
        { cancelRefetch: false },
      );
    }
  };
  const latestRefresh = useRef(refresh);
  useEffect(() => {
    latestRefresh.current = refresh;
  });

  // The room of the session, joined again after every reconnection; meanwhile the page says
  // it is not live, and catches up with a fresh snapshot once back.
  const [connected, setConnected] = useState(true);
  useEffect(() => {
    const client = realtime();
    const join = () => client.emit('monitor:join', { sessionId: id });
    const onConnect = () => {
      setConnected(true);
      join();
      latestRefresh.current();
    };
    const onDisconnect = () => setConnected(false);
    join();
    client.on('connect', onConnect);
    client.on('disconnect', onDisconnect);
    return () => {
      client.off('connect', onConnect);
      client.off('disconnect', onDisconnect);
      client.emit('monitor:leave', { sessionId: id });
    };
  }, [id]);

  useRealtimeEvent('monitor:event', (payload) => {
    const parsed = monitorEventSchema.safeParse(payload);
    if (!parsed.success || parsed.data.sessionId !== id) return;
    const event = parsed.data;
    // A short tone for a red alert or a stop, when the teacher wants it (US-37).
    if (soundOn.current && ((event.level ?? 0) >= 3 || event.kind === 'stopped')) beep();
    setHeard((before) => mergeEvents(before, [event]));
    refresh(event.attemptId);
  });

  const [filter, setFilter] = useState<MonitorFilter>('tat_ca');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<'learners' | 'events'>('learners');

  // Only before the first snapshot: a failed refresh later keeps what is on screen.
  if (!snapshot.data) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">Giám sát trực tiếp</h1>
        {snapshot.isError ? <LoadError what="ca thi" query={snapshot} /> : <ListSkeleton />}
      </div>
    );
  }

  const data = snapshot.data;
  const events = mergeEvents(heard, data.events);
  const now = serverNowOf(data);
  const rows = sortByRisk(data.learners);
  const shown = filterMonitor(rows, filter, query);
  const summary = monitorSummary(rows);
  const names = new Map(data.learners.map((row) => [row.learnerId, row.name]));
  const chosen = rows.find((row) => row.learnerId === selected) ?? null;
  const live = data.session.state === 'dang_mo' || data.session.state === 'dong_vao_thi';

  const tiles = (
    <ul aria-label="Tổng hợp" className={cn('grid gap-2', wide ? 'grid-cols-5' : 'grid-cols-4')}>
      <Tile label="Đang làm" value={summary.working} />
      <Tile label="Đã nộp" value={summary.submitted} />
      {wide && (
        <Tile
          label="Chưa vào"
          value={summary.notStarted}
          note={`Hạn vào thi ${timeOf(data.session.closeAt)}`}
        />
      )}
      <Tile label="Bị dừng" value={summary.stopped} danger />
      <Tile label={wide ? 'Cần chú ý' : 'Chú ý'} value={summary.attention} attention />
    </ul>
  );

  const learnerList = (
    <section aria-labelledby="learners-title" className="flex min-w-0 flex-col gap-3">
      <h2 id="learners-title" className="font-semibold">
        Người học · rủi ro cao xếp trước
      </h2>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc người học">
        {MONITOR_FILTERS.map((key) => {
          const count = filterMonitor(rows, key, '').length;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={cn(
                'min-h-11 rounded-full border px-3 text-sm',
                filter === key
                  ? 'border-primary bg-primary-soft text-primary-strong'
                  : 'border-border bg-surface',
              )}
            >
              {FILTER_LABELS[key]} ({count})
            </button>
          );
        })}
      </div>
      <input
        type="search"
        aria-label="Tìm theo tên hoặc mã"
        placeholder="Tìm theo tên hoặc mã"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="min-h-11 rounded-lg border border-input bg-surface px-3"
      />
      {shown.length === 0 ? (
        <p className="text-subtle">Không có người học nào khớp.</p>
      ) : (
        <ul
          aria-label="Người học"
          className={cn(
            'grid gap-2',
            wide ? 'grid-cols-[repeat(auto-fill,minmax(200px,1fr))]' : 'grid-cols-1',
          )}
        >
          {shown.map((row) => (
            <li key={row.learnerId}>
              <LearnerCard
                row={row}
                total={data.questionCount}
                now={now}
                camera={data.session.camera !== 'tat'}
                selected={row.learnerId === selected}
                onSelect={() => setSelected(row.learnerId)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  const eventList = (
    <section aria-labelledby="events-title" className="flex flex-col gap-2">
      <h2 id="events-title" className="font-semibold">
        Sự kiện mới
      </h2>
      {events.length === 0 ? (
        <p className="text-subtle">Chưa có sự kiện nào.</p>
      ) : (
        <ul aria-label="Sự kiện mới" className="flex flex-col divide-y divide-border">
          {events.map((event) => (
            <li key={eventKey(event)}>
              <button
                type="button"
                onClick={() => setSelected(event.learnerId)}
                className="flex min-h-11 w-full items-start gap-2 py-2 text-left"
              >
                <span className="tabular-nums text-subtle">{timeOf(event.at)}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-1.5 size-2 shrink-0 rounded-full',
                    (event.level ?? 0) >= 3 || event.kind === 'stopped'
                      ? 'bg-danger'
                      : event.level === 2
                        ? 'bg-warning'
                        : 'bg-border-strong',
                  )}
                />
                <span>
                  <strong>{names.get(event.learnerId) ?? 'Người học'}</strong> {describe(event)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  const latest = events[0];
  const banners = (
    <>
      {/* Read out once per new event, whichever tab is open. */}
      <p role="status" aria-live="polite" className="sr-only">
        {latest ? `${names.get(latest.learnerId) ?? 'Người học'} ${describe(latest)}` : ''}
      </p>
      {!connected && (
        <p
          role="alert"
          className="rounded-lg border border-warning-border bg-warning-soft p-3 text-warning-foreground"
        >
          Mất kết nối, đang thử lại… Thẻ và sự kiện tạm thời chưa cập nhật trực tiếp.
        </p>
      )}
      {snapshot.isError && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-warning-border bg-warning-soft p-3 text-warning-foreground"
        >
          <span>
            Chưa làm mới được ({snapshot.error.message}). Đang hiện dữ liệu lúc{' '}
            {timeOf(data.serverTime)}.
          </span>
          <Button variant="outline" className="min-h-11" onClick={() => void snapshot.refetch()}>
            Thử lại
          </Button>
        </div>
      )}
    </>
  );

  const header = (
    <div className="flex flex-col gap-1">
      {live && (
        <p className="flex items-center gap-2 text-[13px] text-subtle">
          <span aria-hidden="true" className="size-2 rounded-full bg-success" />
          {wide
            ? 'Ca thi đang diễn ra · giám sát trực tiếp'
            : `Đang diễn ra · ${timeOf(new Date(now).toISOString())}`}
        </p>
      )}
      <h1 className="text-xl font-semibold">{data.session.title}</h1>
      <div className="flex flex-wrap items-center gap-2">
        {wide && (
          <button
            type="button"
            aria-pressed={sound}
            onClick={() => {
              unlockSound();
              setSound(!sound);
            }}
            className={cn(
              'inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm',
              sound
                ? 'border-primary bg-primary-soft text-primary-strong'
                : 'border-border bg-surface',
            )}
          >
            {sound ? (
              <Bell aria-hidden="true" className="size-4" />
            ) : (
              <BellOff aria-hidden="true" className="size-4" />
            )}
            Âm báo đỏ
          </button>
        )}
        <PushControl />
      </div>
      {wide && (
        <p className="text-[13px] text-subtle">
          {data.session.classroomName} · Mở {timeOf(data.session.openAt)} · Hạn vào thi{' '}
          {timeOf(data.session.closeAt)} · {data.session.durationMinutes} phút mỗi bài
          {data.session.lateFullTime ? ', vào muộn vẫn đủ giờ' : ''} · Bây giờ{' '}
          {timeOf(new Date(now).toISOString())}
        </p>
      )}
    </div>
  );

  const detail = chosen ? (
    <LearnerDetail row={chosen} total={data.questionCount} now={now} />
  ) : null;

  if (wide) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        {banners}
        {tiles}
        <div className="grid gap-4 min-[900px]:grid-cols-[minmax(0,1fr)_400px]">
          {learnerList}
          <aside className="flex flex-col gap-4">
            {detail ?? (
              <p className="rounded-xl border border-border bg-surface p-4 text-subtle">
                Chọn một người học để xem nhật ký vi phạm.
              </p>
            )}
            <div className="rounded-xl border border-border bg-surface p-4">{eventList}</div>
          </aside>
        </div>
      </div>
    );
  }

  // Phone (US-35): one column, the detail full screen, a bottom bar.
  return (
    <div className="flex flex-col gap-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))]">
      {header}
      {banners}
      {tiles}
      {tab === 'learners' ? learnerList : eventList}
      <Sheet open={chosen !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent side="bottom" className="h-dvh max-h-dvh gap-3 overflow-y-auto p-4">
          <SheetTitle>{chosen?.name ?? ''}</SheetTitle>
          <SheetDescription className="sr-only">Chi tiết và nhật ký vi phạm</SheetDescription>
          {detail}
        </SheetContent>
      </Sheet>
      <nav
        aria-label="Giám sát"
        className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-3 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]"
      >
        <BottomTab
          label="Người học"
          icon={<Users aria-hidden="true" />}
          active={tab === 'learners'}
          onClick={() => setTab('learners')}
        />
        <BottomTab
          label="Sự kiện"
          icon={<List aria-hidden="true" />}
          active={tab === 'events'}
          onClick={() => setTab('events')}
        />
        <BottomTab
          label="Âm báo"
          icon={sound ? <Bell aria-hidden="true" /> : <BellOff aria-hidden="true" />}
          active={sound}
          onClick={() => {
            unlockSound();
            setSound(!sound);
          }}
        />
      </nav>
    </div>
  );
}

function Tile({
  label,
  value,
  note,
  danger,
  attention,
}: {
  label: string;
  value: number;
  note?: string;
  danger?: boolean;
  attention?: boolean;
}) {
  return (
    <li
      className={cn(
        'rounded-xl border border-border bg-surface p-3',
        attention && 'border-warning-border bg-warning-soft',
      )}
    >
      <p className="text-[13px] text-subtle">{label}</p>
      <p
        className={cn('text-2xl font-semibold tabular-nums', danger && value > 0 && 'text-danger')}
      >
        {value}
      </p>
      {note && <p className="text-[12px] text-subtle">{note}</p>}
    </li>
  );
}

function LearnerCard({
  row,
  total,
  now,
  camera,
  selected,
  onSelect,
}: {
  row: MonitorLearner;
  total: number;
  now: number;
  /** The session uses the camera, so a card says when it is off. */
  camera: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const state = monitorStateOf(row);
  const chip = chipOf(row, now);
  return (
    <button
      type="button"
      data-learner={row.learnerId}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'flex w-full flex-col gap-2 rounded-xl border border-border bg-surface p-3 text-left',
        CARD_STYLE[state],
        selected && 'outline-2 outline-offset-2 outline-foreground',
      )}
    >
      <span className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold"
        >
          {initialsOf(row.name)}
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium">{row.name}</span>
          <span className="block truncate text-[13px] text-subtle">
            {[row.code, row.device ? DEVICE[row.device] : null].filter(Boolean).join(' · ')}
            {camera && row.status !== 'chua_vao' && !row.cameraOn ? ' · Camera tắt' : ''}
          </span>
        </span>
      </span>
      <span
        className={cn('w-fit rounded-full border px-2 py-0.5 text-xs font-medium', chip.className)}
      >
        {chip.text}
      </span>
      {row.status !== 'chua_vao' && (
        <span className="flex items-center gap-2 text-[13px]">
          <span className="h-1.5 flex-1 rounded-full bg-muted">
            <span
              className="block h-full rounded-full bg-primary"
              style={{ width: `${total ? Math.min(100, (row.answered / total) * 100) : 0}%` }}
            />
          </span>
          <span className="tabular-nums">
            {row.answered}/{total}
          </span>
        </span>
      )}
      {needsAttention(row) && <span className="sr-only">Cần chú ý</span>}
    </button>
  );
}

function LearnerDetail({ row, total, now }: { row: MonitorLearner; total: number; now: number }) {
  const log = useQuery<{ violations: MonitorViolation[] }, ApiError>({
    queryKey: ['monitor-violations', row.attemptId],
    queryFn: ({ signal }) => apiFetch(`/monitor/attempts/${row.attemptId}/violations`, { signal }),
    enabled: row.attemptId !== null,
  });
  const chip = chipOf(row, now);
  const queryClient = useQueryClient();
  const [dismissing, setDismissing] = useState<MonitorViolation | null>(null);
  const [reason, setReason] = useState('');
  const [reopening, setReopening] = useState(false);
  const [reopenMinutes, setReopenMinutes] = useState('0');
  const [customMinutes, setCustomMinutes] = useState('');
  const act = useMutation<AttemptActionResult, ApiError, { path: string; body: object }>({
    mutationFn: ({ path, body }) => apiFetch(path, { method: 'POST', body }),
    onSuccess: async () => {
      setDismissing(null);
      setReopening(false);
      setReason('');
      setCustomMinutes('');
      await queryClient.invalidateQueries({ queryKey: ['monitor'] });
      await queryClient.invalidateQueries({ queryKey: ['monitor-violations', row.attemptId] });
    },
  });
  const minutesIn = (text: string, min: number) => {
    const value = Number(text);
    return text.trim() !== '' && Number.isInteger(value) && value >= min && value <= 120
      ? value
      : null;
  };
  const custom = minutesIn(customMinutes, 1);
  const reopenBy = minutesIn(reopenMinutes, 0);
  const actionError = act.isError ? (
    <p role="alert" className="text-danger-foreground">
      {act.error.message}
    </p>
  ) : null;
  const addMinutes = (minutes: number) =>
    act.mutate({ path: `/attempts/${row.attemptId}/extra-time`, body: { minutes } });
  const left =
    row.status === 'dang_lam' && row.deadlineAt
      ? Math.max(0, Math.ceil((Date.parse(row.deadlineAt) - now) / 60_000))
      : null;
  return (
    <section
      aria-label={row.name}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted font-semibold"
        >
          {initialsOf(row.name)}
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold">{row.name}</p>
          <p className="text-[13px] text-subtle">
            {[
              row.code,
              row.device ? DEVICE[row.device] : null,
              row.startedAt ? `vào thi ${timeOf(row.startedAt)}` : 'chưa vào thi',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </div>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span>
          Đã làm {row.answered}/{total}
          {left !== null ? ` · còn ${left} phút` : ''}
        </span>
        <span className={cn('rounded-full border px-2 py-0.5 text-xs font-medium', chip.className)}>
          {chip.text}
        </span>
      </p>
      <h3 className="font-medium">Nhật ký vi phạm</h3>
      {row.transfers?.map((t, i) => (
        <p key={i} className="text-sm">
          Chuyển phiên {new Date(t.at).toLocaleTimeString('vi-VN')} · {DEVICE[t.from]} →{' '}
          {DEVICE[t.to]}
        </p>
      ))}
      {row.attemptId === null ? (
        <p className="text-subtle">Chưa vào thi.</p>
      ) : log.isError ? (
        <LoadError what="nhật ký vi phạm" query={log} />
      ) : !log.data ? (
        <ListSkeleton rows={2} />
      ) : log.data.violations.length === 0 ? (
        <p className="text-subtle">Chưa có vi phạm nào.</p>
      ) : (
        <ul aria-label="Nhật ký vi phạm" className="flex flex-col gap-2">
          {log.data.violations.map((violation) => (
            <li key={violation.id} className="flex items-start gap-2 text-sm">
              <span className="tabular-nums text-subtle">{timeOf(violation.at)}</span>
              <span
                aria-hidden="true"
                className={cn(
                  'mt-1.5 size-2 shrink-0 rounded-full',
                  (violation.level ?? 0) >= 3
                    ? 'bg-danger'
                    : violation.level === 2
                      ? 'bg-warning'
                      : 'bg-border-strong',
                )}
              />
              <span className="flex-1">
                {violation.reason}
                {violation.eventCount > 1 ? ` (${violation.eventCount} sự kiện)` : ''}
                <span className="block text-[13px] text-subtle">
                  {violation.handling === 'da_go'
                    ? `Đã gỡ${violation.dismissReason ? ` · ${violation.dismissReason}` : ''}`
                    : violation.counted && violation.level
                      ? LEVEL[violation.level]
                      : 'Chỉ ghi nhận, không tính'}
                </span>
                {violation.hasEvidence && <EvidenceToggle violation={violation} />}
              </span>
              {violation.counted && violation.handling === 'chua' && (
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  aria-label={`Gỡ vi phạm lúc ${timeOf(violation.at)}: ${violation.reason}`}
                  onClick={() => setDismissing(violation)}
                >
                  Gỡ
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {row.attemptId !== null && (
        <div className="flex flex-col gap-2 border-t border-border pt-3">
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Cộng thêm phút"
          >
            {[5, 10, 15].map((minutes) => (
              <Button
                key={minutes}
                variant="outline"
                className="min-h-11"
                disabled={row.status !== 'dang_lam' || act.isPending}
                onClick={() => addMinutes(minutes)}
              >
                Cộng {minutes} phút
              </Button>
            ))}
            <label className="sr-only" htmlFor={`minutes-${row.attemptId}`}>
              Số phút khác
            </label>
            <input
              id={`minutes-${row.attemptId}`}
              type="number"
              min={1}
              max={120}
              inputMode="numeric"
              placeholder="Phút"
              value={customMinutes}
              onChange={(event) => setCustomMinutes(event.target.value)}
              disabled={row.status !== 'dang_lam'}
              className="min-h-11 w-20 rounded-lg border border-input bg-surface px-2"
            />
            <Button
              variant="outline"
              className="min-h-11"
              disabled={row.status !== 'dang_lam' || custom === null || act.isPending}
              onClick={() => custom !== null && addMinutes(custom)}
            >
              Cộng
            </Button>
          </div>
          <Button
            className="min-h-11 self-start"
            disabled={row.status !== 'bi_dung' || act.isPending}
            onClick={() => setReopening(true)}
          >
            Mở lại bài
          </Button>
          <p className="text-[13px] text-subtle">
            Gỡ một vi phạm thì bộ đếm giảm 1. Nút Mở lại bài chỉ dùng được khi bài đã bị dừng.
          </p>
          {!dismissing && !reopening && actionError}
        </div>
      )}
      <ConfirmDialog
        open={dismissing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDismissing(null);
            act.reset();
          }
        }}
        title="Gỡ vi phạm này?"
        description={
          <div className="flex flex-col gap-2">
            <p>
              {dismissing?.reason} lúc {dismissing ? timeOf(dismissing.at) : ''}. Bộ đếm của người
              học giảm đi 1 và họ thấy số mới ngay.
            </p>
            <label className="flex flex-col gap-1 text-foreground">
              Lý do (không bắt buộc)
              <textarea
                value={reason}
                maxLength={500}
                onChange={(event) => setReason(event.target.value)}
                className="min-h-20 rounded-lg border border-input bg-surface p-2"
              />
            </label>
            {actionError}
          </div>
        }
        confirmLabel="Gỡ vi phạm"
        busy={act.isPending}
        onConfirm={() =>
          dismissing &&
          act.mutate({
            path: `/violations/${dismissing.id}/dismiss`,
            body: reason.trim() ? { reason: reason.trim() } : {},
          })
        }
      />
      <ConfirmDialog
        open={reopening}
        onOpenChange={(open) => {
          setReopening(open);
          if (!open) act.reset();
        }}
        title={`Mở lại bài của ${row.name}?`}
        description={
          <div className="flex flex-col gap-2">
            <p>
              Bài trở lại trạng thái đang làm, số vi phạm giữ nguyên nên lần vi phạm tiếp theo sẽ
              dừng bài lần nữa.
            </p>
            <label className="flex flex-col gap-1 text-foreground">
              Cộng thêm (phút)
              <input
                type="number"
                min={0}
                max={120}
                inputMode="numeric"
                value={reopenMinutes}
                onChange={(event) => setReopenMinutes(event.target.value)}
                className="min-h-11 w-24 rounded-lg border border-input bg-surface px-2"
              />
            </label>
            {reopenBy === null && (
              <p className="text-danger-foreground">Nhập số phút nguyên từ 0 đến 120.</p>
            )}
            {actionError}
          </div>
        }
        confirmLabel="Mở lại bài"
        busy={act.isPending}
        onConfirm={() =>
          reopenBy !== null &&
          act.mutate({
            path: `/attempts/${row.attemptId}/reopen`,
            body: { extraMinutes: reopenBy },
          })
        }
      />
    </section>
  );
}

function BottomTab({
  label,
  icon,
  active,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex min-h-14 flex-col items-center justify-center gap-0.5 text-[12px]',
        active && 'text-primary-strong',
      )}
    >
      {icon}
      {label}
    </button>
  );
}

const SOUND_KEY = 'g8:sound';

/** "Âm báo đỏ": on unless the teacher turned it off on this device (US-37 criterion 4). */
function useRememberedSound(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return window.localStorage.getItem(SOUND_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const set = (next: boolean) => {
    setOn(next);
    try {
      window.localStorage.setItem(SOUND_KEY, next ? 'on' : 'off');
    } catch {
      // Not remembered on this device; the choice still holds while the page is open.
    }
  };
  return [on, set];
}

/** Web Push on this device (US-37 criteria 1 to 3). */
function PushControl() {
  const config = useQuery<PushConfig, ApiError>({
    queryKey: ['push-config'],
    queryFn: ({ signal }) => apiFetch<PushConfig>('/push/config', { signal }),
    staleTime: Infinity,
  });
  const usable = config.data?.enabled === true && pushSupport() === 'supported';
  // Whether this device really has a subscription (sent again to the server), not only
  // whether the browser once allowed notifications.
  const current = useQuery({
    queryKey: ['push-current'],
    queryFn: () => currentPush(),
    enabled: usable,
    retry: false,
    staleTime: Infinity,
  });
  const [state, setState] = useState<'idle' | 'busy' | 'on' | 'off' | 'denied' | 'failed'>('idle');
  if (!config.data) return null;
  if (!config.data.enabled || !config.data.publicKey) {
    return (
      <p className="text-[13px] text-subtle">
        Thông báo đẩy chưa được bật trên máy chủ; trang vẫn phát âm báo và hiện thông báo trong web.
      </p>
    );
  }
  const support = pushSupport();
  if (support === 'iphone_needs_home_screen') {
    return (
      <p className="text-[13px] text-subtle">
        Trên iPhone hoặc iPad, chọn Chia sẻ → Thêm vào màn hình chính, rồi mở trang từ biểu tượng đó
        để bật thông báo đẩy.
      </p>
    );
  }
  if (support === 'unsupported') {
    return <p className="text-[13px] text-subtle">Trình duyệt này không nhận thông báo đẩy.</p>;
  }
  const on = state === 'on' || (state !== 'off' && current.data === true);
  const key = config.data.publicKey;
  if (on) {
    return (
      <span className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] text-subtle">Đã bật thông báo đẩy trên thiết bị này.</span>
        <Button
          variant="outline"
          className="min-h-11"
          disabled={state === 'busy'}
          onClick={() => {
            setState('busy');
            disablePush()
              .then(() => setState('off'))
              .catch(() => setState('failed'));
          }}
        >
          Tắt thông báo đẩy
        </Button>
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        className="min-h-11"
        disabled={state === 'busy'}
        onClick={() => {
          setState('busy');
          enablePush(key)
            .then((granted) => setState(granted ? 'on' : 'denied'))
            .catch(() => setState('failed'));
        }}
      >
        Bật thông báo đẩy
      </Button>
      {state === 'denied' && (
        <span className="text-[13px] text-subtle">
          Trình duyệt chưa cho phép thông báo; hãy bật lại trong cài đặt của trang.
        </span>
      )}
      {state === 'failed' && (
        <span role="alert" className="text-[13px] text-danger-foreground">
          Chưa đổi được thông báo đẩy. Hãy thử lại.
        </span>
      )}
    </span>
  );
}
