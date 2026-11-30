import type { CameraPorts, CameraVideo } from './camera-monitor';
import { fitJpeg, scaledSize } from './evidence';

/** A video that plays the camera off screen: frames are read from it even on a phone layout. */
export class HiddenVideo implements CameraVideo {
  private readonly video: HTMLVideoElement;

  constructor(stream: MediaStream) {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    video.setAttribute('aria-hidden', 'true');
    // In the page (some browsers pause a video that is not), but neither seen nor in the way.
    Object.assign(video.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: '1px',
      height: '1px',
      opacity: '0',
      pointerEvents: 'none',
    });
    document.body.append(video);
    void video.play().catch(() => undefined);
    this.video = video;
  }

  ready(): boolean {
    return this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && this.video.videoWidth > 0;
  }

  grab(): Promise<ImageBitmap> {
    return createImageBitmap(this.video);
  }

  capture(): () => Promise<Blob | null> {
    const { width, height } = scaledSize(this.video.videoWidth, this.video.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return () => Promise.resolve(null);
    context.drawImage(this.video, 0, 0, width, height);
    return () =>
      fitJpeg((quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality)));
  }

  close(): void {
    this.video.srcObject = null;
    this.video.remove();
  }
}

/** The real browser behind `CameraMonitor`. */
export class BrowserCameraPorts implements CameraPorts {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream> {
    return navigator.mediaDevices?.getUserMedia
      ? navigator.mediaDevices.getUserMedia(constraints)
      : Promise.reject(Object.assign(new Error('No camera API'), { name: 'NotFoundError' }));
  }

  createWorker(): Worker {
    return new Worker(new URL('../../../workers/proctoring.worker.ts', import.meta.url), {
      type: 'module',
    });
  }

  openVideo(stream: MediaStream): CameraVideo {
    return new HiddenVideo(stream);
  }

  now(): number {
    return performance.now();
  }
}
