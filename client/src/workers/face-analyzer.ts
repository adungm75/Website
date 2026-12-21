import {
  FaceDetector,
  FaceLandmarker,
  FilesetResolver,
  ObjectDetector,
  type BoundingBox,
  type Detection,
} from '@mediapipe/tasks-vision';
import type { Device } from '@app/shared';
import type { FaceReading } from '@/features/attempt/camera/camera-rules';
import { yawDegrees } from '@/features/attempt/camera/head-pose';

const PHONE_SCORE = 0.55;

/** Recheck a weak candidate at a larger scale without lowering the reporting threshold. */
export function detectPhone(
  detector: Pick<ObjectDetector, 'detect'>,
  frame: ImageBitmap,
): BoundingBox | undefined {
  const candidate = detector.detect(frame).detections[0];
  const box = candidate?.boundingBox;
  if (!box) return;
  if (candidate.categories[0]!.score >= PHONE_SCORE) return box;

  const side = Math.min(frame.width, frame.height);
  if (frame.width === frame.height) return;
  const offset = (center: number, size: number) =>
    Math.max(0, Math.min(size - side, Math.round(center - side / 2)));
  const x = offset(box.originX + box.width / 2, frame.width);
  const y = offset(box.originY + box.height / 2, frame.height);
  const crop = new OffscreenCanvas(side, side);
  const context = crop.getContext('2d');
  if (!context) return;
  context.drawImage(frame, x, y, side, side, 0, 0, side, side);
  const confirmed = detector.detect(crop).detections[0];
  if (!confirmed?.boundingBox || confirmed.categories[0]!.score < PHONE_SCORE) return;
  const { originX, originY } = confirmed.boundingBox;
  return { ...confirmed.boundingBox, originX: originX + x, originY: originY + y };
}

/** Discount extra face boxes mostly contained in a phone, keeping people beside it. */
export function countFaces(detections: Detection[], phone?: BoundingBox): number {
  if (!phone || detections.length < 2) return detections.length;
  const outside = detections.filter(({ boundingBox: face }) => {
    if (!face) return true;
    const width =
      Math.min(face.originX + face.width, phone.originX + phone.width) -
      Math.max(face.originX, phone.originX);
    const height =
      Math.min(face.originY + face.height, phone.originY + phone.height) -
      Math.max(face.originY, phone.originY);
    return Math.max(0, width) * Math.max(0, height) < 0.75 * face.width * face.height;
  });
  return Math.max(1, outside.length);
}

/**
 * MediaPipe in the worker (section 8.9): Face Detector counts the faces; on a computer, Face
 * Landmarker gives the main face's transformation matrix for the head turn. Only a count, an
 * angle and the presence of a phone leave this class. Every file comes from this site
 * (US-38 criterion 4): the models from `<base>/`, the Wasm runtime from `<base>/wasm/`.
 */
export class FaceAnalyzer {
  private constructor(
    private readonly detector: FaceDetector,
    private readonly landmarker: FaceLandmarker | null,
    private readonly phoneDetector: ObjectDetector | null,
  ) {}

  static async create(device: Device, base: string, phoneDetection = false): Promise<FaceAnalyzer> {
    // `true`: the ES module build of the runtime, which a module worker can import.
    const fileset = await FilesetResolver.forVisionTasks(`${base}/wasm`, true);
    // MediaPipe takes the runtime's factory from `self.ModuleFactory` and clears it after each
    // task, while an ES module runs only once however often it is imported: without putting the
    // factory back, the second task fails with "ModuleFactory not set".
    const runtime = (await import(/* @vite-ignore */ fileset.wasmLoaderPath)) as {
      default: unknown;
    };
    const scope = self as unknown as { ModuleFactory?: unknown };
    const task = <T>(create: () => Promise<T>): Promise<T> => {
      scope.ModuleFactory = runtime.default;
      return create();
    };
    const detector = await task(() =>
      FaceDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${base}/blaze_face_short_range.tflite`, delegate: 'CPU' },
        runningMode: 'VIDEO',
        minDetectionConfidence: 0.5,
      }),
    );
    // A turned head (03) is told on a computer only, so a phone spares the second model.
    const landmarker =
      device === 'may_tinh'
        ? await task(() =>
            FaceLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: `${base}/face_landmarker.task`, delegate: 'CPU' },
              runningMode: 'VIDEO',
              numFaces: 2,
              outputFacialTransformationMatrixes: true,
            }),
          )
        : null;
    const phoneDetector = phoneDetection
      ? await task(() =>
          ObjectDetector.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: `${base}/efficientdet_lite0.tflite`, delegate: 'CPU' },
            runningMode: 'IMAGE',
            categoryAllowlist: ['cell phone'],
            scoreThreshold: 0.15,
            maxResults: 1,
          }),
        )
      : null;
    return new FaceAnalyzer(detector, landmarker, phoneDetector);
  }

  /** @param at a steadily increasing time in milliseconds, as MediaPipe's video mode needs. */
  analyze(frame: ImageBitmap, at: number): FaceReading {
    const phoneBox = this.phoneDetector ? detectPhone(this.phoneDetector, frame) : undefined;
    const phone = !!phoneBox;
    const faces = countFaces(this.detector.detectForVideo(frame, at).detections, phoneBox);
    if (faces === 0 || !this.landmarker) return { faces, phone, yaw: null };
    const result = this.landmarker.detectForVideo(frame, at);
    const main = this.largest(result.faceLandmarks);
    const matrix = main === null ? undefined : result.facialTransformationMatrixes[main];
    return { faces, phone, yaw: matrix ? yawDegrees(matrix.data) : null };
  }

  close(): void {
    this.phoneDetector?.close();
    this.detector.close();
    this.landmarker?.close();
  }

  /** The face nearest the camera: the widest spread of landmarks. */
  private largest(faces: { x: number }[][]): number | null {
    let best: number | null = null;
    let widest = -1;
    faces.forEach((points, index) => {
      const xs = points.map((point) => point.x);
      const width = Math.max(...xs) - Math.min(...xs);
      if (width > widest) {
        widest = width;
        best = index;
      }
    });
    return best;
  }
}
