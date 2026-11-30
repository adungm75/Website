import { CAMERA_FPS, type CameraType, type Device } from '@app/shared';
import { CameraRules } from '@/features/attempt/camera/camera-rules';
import { FaceAnalyzer } from '@/workers/face-analyzer';

/**
 * The page behind `npm run eval:camera` (US-42): the same `FaceAnalyzer` and `CameraRules` as an
 * exam, run on a video frame by frame at the exam's pace (5 or 2 frames a second of video time).
 * Seeking makes the result the same on a fast or a slow machine.
 */
declare global {
  interface Window {
    evaluateVideo(url: string, device: Device): Promise<{ type: CameraType; at: number }[]>;
    makeGreyVideo(seconds: number): Promise<string>;
  }
}

function once(target: EventTarget, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      target.removeEventListener('error', failed);
      resolve();
    };
    const failed = () => {
      target.removeEventListener(name, done);
      reject(new Error(`Video error while waiting for ${name}`));
    };
    target.addEventListener(name, done, { once: true });
    target.addEventListener('error', failed, { once: true });
  });
}

/** A video's length; a recording from MediaRecorder only knows it once seeked to its end. */
async function durationOf(video: HTMLVideoElement): Promise<number> {
  if (Number.isFinite(video.duration)) return video.duration;
  const known = once(video, 'durationchange');
  video.currentTime = Number.MAX_SAFE_INTEGER;
  await known;
  return video.duration;
}

window.evaluateVideo = async (url, device) => {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  // The whole file in memory: seeking a video served without ranges lands on the wrong frame.
  const local = url.startsWith('blob:')
    ? url
    : URL.createObjectURL(await (await fetch(url)).blob());
  video.src = local;
  await once(video, 'loadeddata');
  const duration = await durationOf(video);
  // One analyzer per video: MediaPipe's video mode needs times that only go forward.
  const analyzer = await FaceAnalyzer.create(device, '/models');
  const rules = new CameraRules(device);
  const step = 1 / CAMERA_FPS[device];
  const found: { type: CameraType; at: number }[] = [];
  try {
    for (let at = 0; at < duration; at += step) {
      const seeked = once(video, 'seeked');
      video.currentTime = at;
      await seeked;
      if (Math.abs(video.currentTime - at) > step / 2) {
        throw new Error(
          `Could not seek to ${at.toFixed(1)} s (got ${video.currentTime.toFixed(1)} s)`,
        );
      }
      const frame = await createImageBitmap(video);
      try {
        const reading = analyzer.analyze(frame, Math.round(at * 1000) + 1);
        for (const type of rules.observe(reading, at * 1000)) found.push({ type, at });
      } finally {
        frame.close();
      }
    }
  } finally {
    analyzer.close();
    if (local !== url) URL.revokeObjectURL(local);
  }
  return found;
};

/** A plain grey video, for `--demo`: no face, so 01 is expected after 3 seconds. */
window.makeGreyVideo = async (seconds) => {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 240;
  const context = canvas.getContext('2d')!;
  const stream = canvas.captureStream(10);
  const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => chunks.push(event.data);
  const stopped = once(recorder, 'stop');
  recorder.start();
  const started = performance.now();
  await new Promise<void>((resolve) => {
    const draw = () => {
      context.fillStyle = '#808080';
      context.fillRect(0, 0, canvas.width, canvas.height);
      if (performance.now() - started < seconds * 1000) requestAnimationFrame(draw);
      else resolve();
    };
    draw();
  });
  recorder.stop();
  await stopped;
  return URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }));
};
