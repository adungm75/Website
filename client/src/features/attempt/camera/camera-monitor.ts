import { CAMERA_FPS, type CameraThresholds, type CameraType, type Device } from '@app/shared';
import type { FromCameraWorker, ToCameraWorker } from '@/workers/camera-protocol';
import { CameraRules } from './camera-rules';

/** What the camera panel shows. */
export type CameraStatus =
  | { kind: 'starting' }
  /** The learner (or the browser's settings) refused the camera. */
  | { kind: 'denied' }
  /** No camera, or a browser without one. */
  | { kind: 'unavailable' }
  /** The camera is on; `faces` is null until the first frame is read. */
  | { kind: 'running'; faces: number | null; phone?: boolean }
  /** The camera is on but the AI could not load on this browser. */
  | { kind: 'model_failed' }
  /** The camera was turned off or unplugged after it started. */
  | { kind: 'stopped' };

/** A hidden video playing the camera, from which frames are taken. */
export interface CameraVideo {
  /** Whether a frame can be taken now. */
  ready(): boolean;
  grab(): Promise<ImageBitmap>;
  /**
   * Keeps the current frame (US-39) and gives a function that encodes it as a JPEG of at most
   * 640 px and 100 KB: the frame is of this moment, the costly encoding only when needed.
   */
  capture(): () => Promise<Blob | null>;
  close(): void;
}

/** What the monitor needs from the browser; tests give fakes. */
export interface CameraPorts {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  createWorker(): Worker;
  openVideo(stream: MediaStream): CameraVideo;
  /** A steady clock in milliseconds (`performance.now()`). */
  now(): number;
}

export interface CameraListener {
  status(status: CameraStatus): void;
  violation(type: CameraType): void;
}

/** Where the model files and the Wasm runtime are served (US-38 criterion 4). */
const MODELS_BASE = '/models';

/**
 * The camera during an exam (US-38): asks for it, plays it in a hidden video, and hands one frame
 * at a time to the worker, at 5 a second on a computer and 2 on a phone. A frame is sent only once
 * the worker answered the last one, so a slow device reads fewer frames instead of falling behind,
 * and the page never waits for the AI. The worker's readings go through `CameraRules`, which says
 * when to report 01 to 03 and 11.
 */
export class CameraMonitor {
  private readonly rules: CameraRules;
  private media: MediaStream | null = null;
  private worker: Worker | null = null;
  private video: CameraVideo | null = null;
  private timer: number | null = null;
  private busy = false;
  private ended = false;
  private lastFaces: number | null = null;
  private current: CameraStatus = { kind: 'starting' };

  constructor(
    private readonly device: Device,
    private readonly ports: CameraPorts,
    private readonly listener: CameraListener,
    thresholds?: CameraThresholds,
    private readonly phoneDetection = false,
  ) {
    this.rules = new CameraRules(device, thresholds);
  }

  /** The camera's stream for a preview, while it is on. */
  get stream(): MediaStream | null {
    return this.media;
  }

  /** For the heartbeat: whether the camera is on, and the faces last seen. */
  get state(): { cameraOn: boolean; faces?: number } {
    const on = this.current.kind === 'running' || this.current.kind === 'model_failed';
    return on && this.lastFaces !== null
      ? { cameraOn: true, faces: this.lastFaces }
      : { cameraOn: on };
  }

  /** A photo of this moment, encoded when called (US-39); null while there is no picture. */
  snapshot(): (() => Promise<Blob | null>) | null {
    if (!this.video?.ready()) return null;
    try {
      const encode = this.video.capture();
      return () => encode().catch(() => null);
    } catch {
      return null;
    }
  }

  async start(): Promise<void> {
    this.setStatus({ kind: 'starting' });
    let stream: MediaStream;
    try {
      stream = await this.ports.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
    } catch (error) {
      if (this.ended) return;
      const name = error instanceof Error ? error.name : '';
      this.setStatus({
        kind: name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable',
      });
      return;
    }
    if (this.ended) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    this.media = stream;
    for (const track of stream.getVideoTracks()) {
      track.onended = () => {
        this.halt();
        this.setStatus({ kind: 'stopped' });
      };
    }
    this.video = this.ports.openVideo(stream);
    const worker = this.ports.createWorker();
    this.worker = worker;
    worker.onmessage = (event: MessageEvent<FromCameraWorker>) => this.receive(event.data);
    worker.onerror = () => {
      if (this.ended || this.worker !== worker) return;
      this.halt();
      this.setStatus({ kind: 'model_failed' });
    };
    this.post({
      kind: 'init',
      device: this.device,
      base: MODELS_BASE,
      ...(this.phoneDetection && { phoneDetection: true }),
    });
    this.setStatus({ kind: 'running', faces: null });
  }

  /** Releases the camera and the worker; nothing is sent after this. */
  stop(): void {
    this.ended = true;
    this.halt();
    for (const track of this.media?.getTracks() ?? []) track.stop();
    this.media = null;
  }

  private receive(message: FromCameraWorker): void {
    if (this.ended) return;
    if (message.kind === 'ready') {
      this.timer = window.setInterval(() => void this.tick(), 1000 / CAMERA_FPS[this.device]);
      return;
    }
    if (message.kind === 'failed') {
      // Kept in the console: the learner sees only that the AI could not run.
      console.warn('Camera AI could not load:', message.reason);
      this.halt();
      this.setStatus({ kind: 'model_failed' });
      return;
    }
    this.busy = false;
    if (message.kind === 'skipped') return;
    const events = this.rules.observe(message, message.at);
    const phone = this.rules.phoneVisible;
    const wasVisible = this.current.kind === 'running' && !!this.current.phone;
    if (message.faces !== this.lastFaces || phone !== wasVisible) {
      this.lastFaces = message.faces;
      this.setStatus({ kind: 'running', faces: message.faces, ...(phone && { phone }) });
    }
    for (const type of events) this.listener.violation(type);
  }

  private async tick(): Promise<void> {
    const { video, worker } = this;
    if (this.busy || !video || !worker || !video.ready()) return;
    this.busy = true;
    try {
      const frame = await video.grab();
      if (this.worker !== worker) {
        frame.close();
        return;
      }
      this.post({ kind: 'frame', frame, at: this.ports.now() }, [frame]);
    } catch {
      this.busy = false;
    }
  }

  /** Stops reading frames and ends the worker, leaving the camera's stream as it is. */
  private halt(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.worker?.terminate();
    this.worker = null;
    this.video?.close();
    this.video = null;
    this.busy = false;
  }

  private post(message: ToCameraWorker, transfer: Transferable[] = []): void {
    this.worker?.postMessage(message, transfer);
  }

  private setStatus(status: CameraStatus): void {
    this.current = status;
    this.listener.status(status);
  }
}
