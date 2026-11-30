import { cn } from 'cn';
import { Camera, CameraOff } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { CameraStatus } from './camera-monitor';
import { Button } from '@/components/ui/button';
import {
  cameraFailed,
  cameraWorking,
  describeCamera,
  PRIVACY_NOTE,
  type Tone,
} from './camera-status';

const TONE_CLASS: Record<Tone, string> = {
  ok: 'text-success',
  warn: 'text-warning-foreground',
  bad: 'text-danger-foreground',
  neutral: 'text-subtle',
};

export function CameraStatusText({ status }: { status: CameraStatus | null }) {
  const { text, tone } = describeCamera(status);
  return (
    <p role="status" className={cn('font-medium', TONE_CLASS[tone])}>
      {text}
    </p>
  );
}

/** The camera as the learner sees it, mirrored like a mirror; 16:9, rounded 12 px. */
export function CameraPreview({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = stream;
    if (stream) void video.play?.()?.catch(() => undefined);
  }, [stream]);
  return (
    <div className="aspect-video overflow-hidden rounded-xl bg-muted">
      {stream ? (
        <video
          ref={ref}
          muted
          playsInline
          aria-label="Hình từ camera"
          className="size-full -scale-x-100 object-cover"
        />
      ) : (
        <div className="flex size-full items-center justify-center text-subtle">
          <CameraOff aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

/** H4 on a computer: the camera card of the right column (section 10.5). */
export function CameraCard({
  status,
  stream,
  online,
  onRetry,
}: {
  status: CameraStatus | null;
  stream: MediaStream | null;
  online: boolean;
  onRetry: () => void;
}) {
  return (
    <section
      aria-labelledby="camera-title"
      className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4"
    >
      <h2 id="camera-title" className="flex items-center gap-2 font-semibold">
        <Camera aria-hidden="true" className="size-4" />
        Camera
      </h2>
      <CameraStatusText status={status} />
      {status && <CameraPreview stream={stream} />}
      {cameraFailed(status) && (
        <Button variant="outline" className="self-start" onClick={onRetry}>
          Thử lại
        </Button>
      )}
      <p className="text-[13px] text-subtle">{PRIVACY_NOTE}</p>
      <p className={cn('text-[13px]', online ? 'text-success' : 'text-danger-foreground')}>
        {online ? 'Kết nối ổn định' : 'Mất kết nối mạng'}
      </p>
    </section>
  );
}

/** H4 on a phone: one line at the end of the question area (section 10.6). */
export function CameraLine({
  status,
  onRetry,
}: {
  status: CameraStatus | null;
  onRetry: () => void;
}) {
  const working = cameraWorking(status);
  const { text } = describeCamera(status);
  const seen =
    status?.kind === 'running' && status.faces !== null
      ? ` · ${text.toLowerCase()}`
      : status?.kind === 'model_failed'
        ? ' · AI camera không chạy'
        : '';
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <p role="status" className="flex items-center gap-2 text-[13px] text-subtle">
        <span
          aria-hidden="true"
          className={cn(
            'size-2 shrink-0 rounded-full',
            status?.kind === 'running' ? 'bg-success' : working ? 'bg-warning' : 'bg-border-strong',
          )}
        />
        {working ? `Camera đang bật${seen} · ảnh chỉ lưu khi có vi phạm` : text}
      </p>
      {cameraFailed(status) && (
        <Button variant="outline" onClick={onRetry}>
          Thử lại
        </Button>
      )}
    </div>
  );
}
