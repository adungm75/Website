import type { Device } from '@app/shared';

/** Messages from the page to the camera worker. */
export type ToCameraWorker =
  | {
      kind: 'init';
      device: Device;
      phoneDetection?: boolean;
      /** Where the model files are served, e.g. `/models`. */ base: string;
    }
  /** One frame, handed over (transferred); `at` is the page's `performance.now()`. */
  | { kind: 'frame'; frame: ImageBitmap; at: number };

/** Messages from the camera worker to the page. */
export type FromCameraWorker =
  | { kind: 'ready' }
  | { kind: 'failed'; reason: string }
  | { kind: 'reading'; at: number; faces: number; phone?: boolean; yaw: number | null }
  /** The frame could not be read (or the models are not loaded): the next one comes soon. */
  | { kind: 'skipped'; at: number };
