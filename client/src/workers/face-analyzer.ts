import {
  FaceDetector,
  FaceLandmarker,
  FilesetResolver,
  ObjectDetector,
} from '@mediapipe/tasks-vision';
import type { Device } from '@app/shared';
import type { FaceReading } from '@/features/attempt/camera/camera-rules';
import { yawDegrees } from '@/features/attempt/camera/head-pose';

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
            runningMode: 'VIDEO',
            categoryAllowlist: ['cell phone'],
            scoreThreshold: 0.55,
            maxResults: 1,
          }),
        )
      : null;
    return new FaceAnalyzer(detector, landmarker, phoneDetector);
  }

  /** @param at a steadily increasing time in milliseconds, as MediaPipe's video mode needs. */
  analyze(frame: ImageBitmap, at: number): FaceReading {
    const phone = this.phoneDetector?.detectForVideo(frame, at).detections.length === 1;
    const faces = this.detector.detectForVideo(frame, at).detections.length;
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
