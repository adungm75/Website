import {
  cameraUseOf,
  START_BLOCK_MESSAGES,
  type CameraUse,
  type Device,
  type PrepareView,
  type StartResult,
} from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { mobileWindowReduced } from './browser-events';
import { Link, useNavigate, useParams } from 'react-router';
import { ListSkeleton, LoadError } from '@/components/load-error';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { apiFetch, type ApiError } from '@/lib/api';
import { formatSchoolTime } from '@/lib/school-time';
import { anchored, useServerNow, type ServerAnchor } from '@/lib/server-clock';
import { useTerms } from '@/lib/school-config';
import { lower } from '@/lib/terms';
import { usePageTitle } from '@/lib/use-page-title';
import { agreeToProctoring } from '../consent/consent-api';
import { ConsentText } from '../consent/ConsentText';
import { ParentRequest } from '../consent/ParentRequest';
import { cameraChosen, chooseCamera } from './camera/camera-choice';
import { CameraPreview, CameraStatusText } from './camera/CameraPanel';
import { cameraWorking, PRIVACY_NOTE } from './camera/camera-status';
import { useCamera } from './camera/use-camera';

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

function Countdown({ view, onOpen }: { view: PrepareView & ServerAnchor; onOpen: () => void }) {
  const left = new Date(view.session.openAt).getTime() - useServerNow(view);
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

/**
 * The camera check of H3 (US-38 criterion 3): a preview and how many faces the AI sees. A camera
 * the session requires opens at once; an optional one waits for the learner, whose choice the
 * exam page follows. @param onWorking whether the camera gives a picture now.
 */
function CameraCheck({
  sessionId,
  device,
  use,
  onWorking,
}: {
  sessionId: string;
  device: Device;
  use: Exclude<CameraUse, 'off'>;
  onWorking: (working: boolean) => void;
}) {
  const [chosen, setChosen] = useState(() => cameraChosen(sessionId));
  const on = use === 'required' || chosen;
  const camera = useCamera(device, on);
  const working = cameraWorking(camera.status);
  const report = useRef(onWorking);
  useEffect(() => {
    report.current = onWorking;
  });
  useEffect(() => report.current(working), [working]);
  const failed =
    camera.status?.kind === 'denied' ||
    camera.status?.kind === 'unavailable' ||
    camera.status?.kind === 'stopped';
  const choose = (next: boolean) => {
    chooseCamera(sessionId, next);
    setChosen(next);
  };

  return (
    <section
      aria-labelledby="camera-check-title"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
    >
      <h2 id="camera-check-title" className="font-semibold">
        Kiểm tra camera
      </h2>
      {use === 'required' ? (
        <p className="text-[13px] text-subtle">Ca thi này yêu cầu bật camera trên máy tính.</p>
      ) : (
        <p className="text-[13px] text-subtle">
          Ca thi này cho phép bạn chọn có dùng camera hay không.
        </p>
      )}
      {on && (
        <>
          <CameraStatusText status={camera.status} />
          <div className="w-full max-w-sm">
            <CameraPreview stream={camera.stream} />
          </div>
        </>
      )}
      <p className="text-[13px] text-subtle">{PRIVACY_NOTE}</p>
      <div className="flex flex-wrap gap-2">
        {on && failed && (
          <Button variant="outline" onClick={camera.retry}>
            Thử lại
          </Button>
        )}
        {use === 'optional' &&
          (chosen ? (
            <Button variant="outline" onClick={() => choose(false)}>
              Tắt camera
            </Button>
          ) : (
            <Button variant="outline" onClick={() => choose(true)}>
              Bật camera
            </Button>
          ))}
      </div>
    </section>
  );
}

/**
 * US-40: what the learner agrees to before a proctored exam. Refusing keeps them out of the
 * online exam and says to contact the teacher; they may read again and agree.
 */
function ConsentStep({ onAgreed }: { onAgreed: () => void }) {
  const terms = useTerms();
  const [refused, setRefused] = useState(false);
  // The button pressed goes away: the keyboard stays on the step, at its title.
  const title = useRef<HTMLHeadingElement>(null);
  const answer = (next: boolean) => {
    setRefused(next);
    window.setTimeout(() => title.current?.focus(), 0);
  };
  const agree = useMutation<unknown, ApiError>({
    mutationFn: agreeToProctoring,
    onSuccess: onAgreed,
  });
  return (
    <section
      aria-labelledby="consent-title"
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
    >
      <h2 id="consent-title" ref={title} tabIndex={-1} className="font-semibold outline-none">
        Đồng ý giám sát
      </h2>
      {refused ? (
        <>
          <Alert tone="info">
            Bạn chưa đồng ý nên không thể làm bài thi trực tuyến. Hãy liên hệ {lower(terms.teacher)}{' '}
            của lớp để được sắp xếp thi trực tiếp.
          </Alert>
          <Button variant="outline" className="self-start" onClick={() => answer(false)}>
            Đọc lại và đồng ý
          </Button>
        </>
      ) : (
        <>
          <p>Ca thi này có giám sát. Hãy đọc kĩ trước khi vào thi.</p>
          <ConsentText />
          {agree.isError && <Alert tone="danger">{agree.error.message}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={agree.isPending} onClick={() => agree.mutate()}>
              Tôi đồng ý
            </Button>
            <Button variant="outline" onClick={() => answer(true)}>
              Không đồng ý
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

function subscribeToSize(check: () => void) {
  window.addEventListener('resize', check);
  return () => window.removeEventListener('resize', check);
}

/** H3: session details and preflight checks, also when transferring an attempt. */
export function PreparePage() {
  const smallWindow = useSyncExternalStore(subscribeToSize, mobileWindowReduced);

  const id = String(useParams().id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const prepare = useQuery<PrepareView & ServerAnchor, ApiError>({
    queryKey: ['prepare', id],
    queryFn: async ({ signal }) =>
      anchored(await apiFetch<PrepareView>(`/sessions/${id}/prepare`, { signal })),
  });
  usePageTitle(prepare.data?.session.title ?? 'Chuẩn bị vào thi');
  const [cameraOk, setCameraOk] = useState(false);
  const start = useMutation({
    mutationFn: () =>
      apiFetch<StartResult>(`/sessions/${id}/start`, {
        method: 'POST',
        body: { transferVersion: prepare.data?.transferVersion },
      }),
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
  // US-40: no camera without a consent that lets it run.
  const cameraUse = view.consent.cameraAllowed
    ? cameraUseOf(session.proctoring, view.device)
    : 'off';
  const withdrawn =
    view.consent.withdrawn && cameraUseOf(session.proctoring, view.device) !== 'off';
  const reduced = session.proctoring.enabled && view.device === 'dien_thoai' && smallWindow;
  const unsupported =
    session.proctoring.enabled &&
    session.proctoring.fullscreen &&
    document.fullscreenEnabled !== true;
  const canStart = view.blocked === null || view.blocked === 'chua_mo';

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
            withdrawn
              ? `${CAMERA_TEXT[session.proctoring.camera]} (camera tắt với bạn vì bạn đã rút lại đồng ý)`
              : CAMERA_TEXT[session.proctoring.camera],
            session.proctoring.fullscreen ? 'toàn màn hình bắt buộc' : null,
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

      {session.proctoring.phoneDetection && cameraUse !== 'off' && (
        <Alert tone="info">
          Khi camera phát hiện điện thoại trong khung hình liên tục 2,5 giây, hệ thống sẽ tính vi
          phạm và cảnh báo bạn. Hệ thống có thể lưu ảnh để giám thị xem xét.
        </Alert>
      )}
      {view.activeAttemptId && (
        <Alert tone="info">
          Bạn đang làm dở bài này. Thời gian vẫn đang chạy. Khi tiếp tục, phiên ở thiết bị hoặc tab
          khác sẽ bị khóa. Chỉ các câu trả lời đã lưu trên máy chủ được chuyển sang.
        </Alert>
      )}
      {view.blocked === 'chua_mo' && (
        <Countdown view={view} onOpen={() => void prepare.refetch()} />
      )}
      {view.blocked && view.blocked !== 'chua_mo' && (
        <Alert tone="info">{START_BLOCK_MESSAGES[view.blocked]}</Alert>
      )}
      {canStart && view.consent.needed && (
        <ConsentStep
          onAgreed={() => {
            void queryClient.invalidateQueries({ queryKey: ['consent'] });
            void prepare.refetch();
          }}
        />
      )}
      {canStart && view.consent.birthDateNeeded && (
        <Alert tone="info">
          Hãy nhập ngày sinh ở <Link to="/tai-khoan">trang Tài khoản</Link> trước khi vào thi.
        </Alert>
      )}
      {canStart && view.consent.parentNeeded && (
        <section
          aria-labelledby="parent-title"
          className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
        >
          <h2 id="parent-title" className="font-semibold">
            Đồng ý của phụ huynh
          </h2>
          <p className="text-[13px] text-subtle">
            Chưa có đồng ý của phụ huynh nên ca thi này không dùng camera; trình duyệt vẫn được giám
            sát.
          </p>
          <ParentRequest />
        </section>
      )}
      {canStart && withdrawn && (
        <Alert tone="info">
          Bạn đã rút lại đồng ý dùng camera nên ca thi này không dùng camera. Bạn có thể đồng ý lại
          ở trang Tài khoản.
        </Alert>
      )}
      {/* Only while the learner may still start: a closed session needs no camera. */}
      {cameraUse !== 'off' && canStart && (
        <CameraCheck
          sessionId={session.id}
          device={view.device}
          use={cameraUse}
          onWorking={setCameraOk}
        />
      )}
      {reduced && (
        <Alert tone="danger">
          Hãy mở rộng cửa sổ thi và tắt chế độ chia màn hình trước khi vào thi.
        </Alert>
      )}
      {unsupported && (
        <Alert tone="danger">
          Trình duyệt này không hỗ trợ toàn màn hình. Hãy dùng trình duyệt hoặc thiết bị khác trước
          khi vào thi.
        </Alert>
      )}
      {start.isError && <Alert tone="danger">{start.error.message}</Alert>}
      <Button
        className="self-start"
        disabled={
          reduced ||
          unsupported ||
          view.blocked !== null ||
          view.consent.needed ||
          view.consent.birthDateNeeded ||
          start.isPending ||
          (cameraUse === 'required' && !cameraOk)
        }
        onClick={() => start.mutate()}
      >
        {view.activeAttemptId ? 'Làm tiếp' : 'Vào thi'}
      </Button>
      {!view.activeAttemptId && (
        <p className="text-[13px] text-subtle">
          Khi vào thi, đồng hồ bắt đầu chạy theo giờ máy chủ và không dừng lại khi tải lại trang.
        </p>
      )}
    </div>
  );
}
