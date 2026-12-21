import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FromCameraWorker, ToCameraWorker } from '@/workers/camera-protocol';
import { CameraMonitor, type CameraPorts, type CameraStatus } from './camera-monitor';
import { describeCamera } from './camera-status';

class FakeWorker {
  sent: ToCameraWorker[] = [];
  terminated = false;
  onmessage: ((event: MessageEvent<FromCameraWorker>) => void) | null = null;
  onerror: (() => void) | null = null;
  postMessage(message: ToCameraWorker) {
    this.sent.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  reply(message: FromCameraWorker) {
    this.onmessage?.({ data: message } as MessageEvent<FromCameraWorker>);
  }
  get frames() {
    return this.sent.filter((message) => message.kind === 'frame');
  }
}

function fakeStream() {
  const track = { stop: vi.fn(), onended: null as null | (() => void) };
  return { track, stream: { getTracks: () => [track], getVideoTracks: () => [track] } };
}

let worker: FakeWorker;
let media: ReturnType<typeof fakeStream>;
let statuses: CameraStatus[];
let violations: string[];
let closeVideo: ReturnType<typeof vi.fn<() => void>>;

function ports(overrides: Partial<CameraPorts> = {}): CameraPorts {
  return {
    getUserMedia: () => Promise.resolve(media.stream as unknown as MediaStream),
    createWorker: () => worker as unknown as Worker,
    openVideo: () => ({
      ready: () => true,
      grab: () => Promise.resolve({ close: vi.fn() } as unknown as ImageBitmap),
      capture: () => () => Promise.resolve(new Blob(['jpeg'])),
      close: closeVideo,
    }),
    now: () => Date.now(),
    ...overrides,
  };
}

function monitor(device: 'may_tinh' | 'dien_thoai' = 'may_tinh', overrides = {}) {
  return new CameraMonitor(device, ports(overrides), {
    status: (status) => statuses.push(status),
    violation: (type) => violations.push(type),
  });
}

/** Lets the pending promises (getUserMedia, grabbing a frame) settle. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  worker = new FakeWorker();
  media = fakeStream();
  statuses = [];
  violations = [];
  closeVideo = vi.fn<() => void>();
});
afterEach(() => vi.useRealTimers());

describe('CameraMonitor (US-38)', () => {
  it('shows a sustained phone next to the unchanged face count until it disappears', async () => {
    const camera = new CameraMonitor(
      'may_tinh',
      ports(),
      {
        status: (status) => statuses.push(status),
        violation: (type) => violations.push(type),
      },
      undefined,
      true,
    );
    await camera.start();
    expect(worker.sent[0]).toMatchObject({ phoneDetection: true });
    worker.reply({ kind: 'ready' });
    const reading = (at: number, phone: boolean) =>
      worker.reply({ kind: 'reading', at, faces: 1, yaw: 0, phone });
    for (let at = 0; at < 2500; at += 500) reading(at, true);
    expect(describeCamera(statuses.at(-1)!).text).toBe('Thấy 1 khuôn mặt');
    reading(2500, true);
    reading(3000, true);
    expect(violations).toEqual(['11']);
    expect(describeCamera(statuses.at(-1)!)).toEqual({
      text: 'Thấy 1 khuôn mặt · Có thể có điện thoại trong khung hình',
      tone: 'warn',
    });
    reading(3500, false);
    expect(describeCamera(statuses.at(-1)!).text).toBe('Thấy 1 khuôn mặt');
  });

  it('says so when the learner refuses the camera, and starts no worker', async () => {
    const denied = Object.assign(new Error('no'), { name: 'NotAllowedError' });
    const camera = monitor('may_tinh', { getUserMedia: () => Promise.reject(denied) });
    await camera.start();
    expect(statuses.at(-1)).toEqual({ kind: 'denied' });
    expect(worker.sent).toEqual([]);
  });

  it('says there is no camera when the device has none', async () => {
    const missing = Object.assign(new Error('none'), { name: 'NotFoundError' });
    await monitor('may_tinh', { getUserMedia: () => Promise.reject(missing) }).start();
    expect(statuses.at(-1)).toEqual({ kind: 'unavailable' });
  });

  it('loads the models from this site in the worker, then shows the camera', async () => {
    await monitor().start();
    expect(worker.sent).toEqual([{ kind: 'init', device: 'may_tinh', base: '/models' }]);
    expect(statuses.at(-1)).toEqual({ kind: 'running', faces: null });
  });

  it('sends 5 frames a second on a computer, never one before the last is answered (criterion 2)', async () => {
    await monitor().start();
    worker.reply({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(1000);
    // The worker has not answered the first frame: nothing piles up.
    expect(worker.frames).toHaveLength(1);
    for (let index = 0; index < 4; index++) {
      const frame = worker.frames.at(-1) as { at: number };
      worker.reply({ kind: 'reading', at: frame.at, faces: 1, yaw: 0 });
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(worker.frames).toHaveLength(5);
  });

  it('sends 2 frames a second on a phone', async () => {
    await monitor('dien_thoai').start();
    worker.reply({ kind: 'ready' });
    for (let index = 0; index < 4; index++) {
      await vi.advanceTimersByTimeAsync(500);
      worker.reply({ kind: 'skipped', at: 0 });
    }
    expect(worker.frames).toHaveLength(4);
  });

  it('shows how many faces it sees, and reports no face after more than 3 seconds once', async () => {
    await monitor().start();
    worker.reply({ kind: 'ready' });
    const answer = (faces: number) => {
      const frame = worker.frames.at(-1) as { at: number };
      worker.reply({ kind: 'reading', at: frame.at, faces, yaw: faces ? 0 : null });
    };
    await vi.advanceTimersByTimeAsync(200);
    answer(1);
    expect(statuses.at(-1)).toEqual({ kind: 'running', faces: 1 });
    for (let index = 0; index < 25; index++) {
      await vi.advanceTimersByTimeAsync(200);
      answer(0);
    }
    expect(statuses.at(-1)).toEqual({ kind: 'running', faces: 0 });
    expect(violations).toEqual(['01']);
  });

  it('keeps the camera on but says the AI cannot run when the models fail to load', async () => {
    const camera = monitor();
    await camera.start();
    worker.reply({ kind: 'failed', reason: 'no wasm' });
    expect(statuses.at(-1)).toEqual({ kind: 'model_failed' });
    expect(camera.stream).not.toBeNull();
  });

  it('stops reading frames when the worker crashes', async () => {
    await monitor().start();
    worker.reply({ kind: 'ready' });
    worker.onerror?.();
    expect(statuses.at(-1)).toEqual({ kind: 'model_failed' });
    expect(worker.terminated).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(worker.frames).toHaveLength(0);
  });

  it('notices the camera being turned off or unplugged', async () => {
    await monitor().start();
    worker.reply({ kind: 'ready' });
    media.track.onended?.();
    expect(statuses.at(-1)).toEqual({ kind: 'stopped' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(worker.frames).toHaveLength(0);
  });

  it('takes a photo while the camera gives a picture, and none once it stopped (US-39)', async () => {
    const camera = monitor();
    expect(camera.snapshot()).toBeNull();
    await camera.start();
    expect(await camera.snapshot()!()).toBeInstanceOf(Blob);
    camera.stop();
    expect(camera.snapshot()).toBeNull();
  });

  it('stop() releases the camera and the worker, and sends nothing more', async () => {
    const camera = monitor();
    await camera.start();
    worker.reply({ kind: 'ready' });
    camera.stop();
    expect(media.track.stop).toHaveBeenCalled();
    expect(worker.terminated).toBe(true);
    expect(closeVideo).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(worker.frames).toHaveLength(0);
  });

  it('a stop while the camera is being asked for releases it as soon as it comes', async () => {
    let grant: (stream: MediaStream) => void = () => undefined;
    const camera = monitor('may_tinh', {
      getUserMedia: () => new Promise<MediaStream>((resolve) => (grant = resolve)),
    });
    const started = camera.start();
    camera.stop();
    grant(media.stream as unknown as MediaStream);
    await started;
    await settle();
    expect(media.track.stop).toHaveBeenCalled();
    expect(worker.sent).toEqual([]);
  });
});
